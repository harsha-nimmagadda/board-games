/**
 * The in-match screen shared by every game: top bar (back, title, status, chat, sound, rules), player strip,
 * the game's own play area, the pass-the-device curtain (pass-and-play with hidden info) and the results sheet.
 * It talks to a MatchSource: a local MatchRunner (offline / host) or the guest's stream of views.
 */
import type { GameDef, GameUI, Outcome, PlayerInfo, Seat, ViewSummary } from '../games/types';
import { seatColor } from '../board/colors';
import type { ChatPanel } from '../ui/chat';
import { openModal, type ModalHandle } from '../ui/dialog';
import { h } from '../ui/dom';
import { setActiveGame } from './theme';
import { readStore, writeStore } from '../ui/storage';
import { sfx } from './sfx';

export interface MatchSource {
  /** View from `seat`'s perspective (null = omniscient). Guests only have their own seat's view. */
  view(seat: Seat | null): unknown;
  submit(seat: Seat, action: unknown): void;
  /** Set by the screen; the source calls it after every change. */
  onChange: (() => void) | null;
}

export interface ResultButton {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export interface MatchScreenOpts {
  root: HTMLElement;
  game: GameDef;
  players: PlayerInfo[];
  settings: unknown;
  localSeats: Seat[];
  source: MatchSource;
  /** Online guests only see their own seat's view, even after the match. */
  guestSeat?: Seat;
  chat?: ChatPanel;
  onBack: () => void;
  resultButtons: () => ResultButton[];
  resultNote?: string;
}

/** Never hold the status or the results longer than this, whatever a game says. */
const MAX_SETTLE_MS = 9000;

export class MatchScreen {
  readonly el: HTMLElement;
  private ui: GameUI<unknown>;
  private stage: HTMLElement;
  private curtain: HTMLElement;
  private stageWrap!: HTMLElement;
  private statusEl: HTMLElement;
  private stripEl: HTMLElement;
  private chatBadge: HTMLElement | null = null;
  private perspective: Seat | null = null;
  /** Seat whose eyes are on the screen right now in hidden-info pass-and-play (curtain lifted for them). */
  private revealedFor: Seat | null = null;
  private results: ModalHandle | null = null;
  private resultsTimer: ReturnType<typeof setTimeout> | null = null;
  private wasOver = false;
  private prevTurnOwner: Seat | null = null;
  private prevCanAct = false;
  private lingerTimer: ReturnType<typeof setTimeout> | null = null;
  private lingerDone = false;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private baseTitle = document.title;
  private titleAlert = false;
  private onVisibility = () => {
    if (!document.hidden) this.clearTitleAlert();
  };
  private destroyed = false;
  private keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && this.opts.chat && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      this.opts.chat.focus();
    }
  };

  constructor(private opts: MatchScreenOpts) {
    const { game } = opts;
    this.statusEl = h('div', { class: 'mbar-status', attrs: { 'aria-live': 'polite' } });
    this.stripEl = h('div', { class: 'strip' });
    const back = h('button', { class: 'icon-btn', text: '←', attrs: { type: 'button', 'aria-label': 'Leave match', title: 'Leave' }, on: { click: () => opts.onBack() } });
    const help = h('button', { class: 'icon-btn', text: '?', attrs: { type: 'button', 'aria-label': 'How to play', title: 'How to play' }, on: { click: () => this.showRules() } });
    const mute = h('button', { class: 'icon-btn', attrs: { type: 'button', 'aria-label': 'Sound' } });
    const syncMute = () => (mute.textContent = sfx.muted ? '🔇' : '🔊');
    syncMute();
    mute.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      syncMute();
    });
    let chatBtn: HTMLElement | null = null;
    if (opts.chat) {
      const chat = opts.chat;
      this.chatBadge = h('span', { class: 'badge-count', attrs: { hidden: '' } });
      chatBtn = h('button', { class: 'icon-btn', text: '💬', attrs: { type: 'button', 'aria-label': 'Chat' }, on: { click: () => chat.setOpen(!chat.open) } }, this.chatBadge);
      chat.onUnread = (n) => {
        if (!this.chatBadge) return;
        this.chatBadge.hidden = n === 0;
        this.chatBadge.textContent = String(n);
      };
      chat.setMode('game');
    }
    this.stage = h('div', { class: 'stage' });
    this.curtain = h('div', { class: 'curtain', attrs: { hidden: '' } });
    this.el = h(
      'div',
      { class: `screen match game-${game.id}` },
      h('header', { class: 'mbar' }, back, h('div', { class: 'mbar-title' }, h('h2', { text: game.name }), this.statusEl), h('div', { class: 'mbar-btns' }, chatBtn, mute, help)),
      this.stripEl,
      (this.stageWrap = h('div', { class: 'stage-wrap' }, this.stage, this.curtain)),
      opts.chat ? opts.chat.el : null,
    );
    setActiveGame(game.id);
    opts.root.replaceChildren(this.el);
    this.ui = game.createUI({
      mount: this.stage,
      players: opts.players,
      settings: game.settings.parse(opts.settings),
      localSeats: opts.localSeats,
      act: (a) => this.act(a),
      sound: (n) => sfx.play(n),
    });
    opts.source.onChange = () => this.refresh();
    window.addEventListener('keydown', this.keyHandler);
    document.addEventListener('visibilitychange', this.onVisibility);
    sfx.play('start');
    this.refresh();
    this.showTips();
  }

  private get hiddenPassAndPlay(): boolean {
    return this.opts.game.hiddenInfo && this.opts.localSeats.length > 1;
  }

  private act(a: unknown): void {
    if (this.destroyed || this.perspective === null) return;
    const sum = this.currentSummary();
    if (!sum.toAct.includes(this.perspective)) return;
    // They know it is their turn: no late "Your turn!" after they have already played.
    this.stageWrap.querySelector('.turn-banner')?.remove();
    this.prevTurnOwner = this.perspective;
    this.prevCanAct = true;
    this.opts.source.submit(this.perspective, a);
  }

  private currentSummary(): ViewSummary {
    const seat = this.opts.guestSeat ?? null;
    return this.opts.game.engine.summary(this.opts.source.view(seat));
  }

  /** Re-render after a state change (or after the curtain is lifted). */
  refresh(): void {
    if (this.destroyed) return;
    const { game, localSeats, source } = this.opts;
    const engine = game.engine;
    const guest = this.opts.guestSeat;
    // The authoritative summary: guests only have their own view; local sources can look at everything.
    const sum = engine.summary(source.view(guest ?? null));
    const over = sum.outcome !== null;

    // Whose eyes are on the device.
    const localToAct = sum.toAct.filter((s) => localSeats.includes(s));
    let persp: Seat | null;
    if (guest !== undefined) persp = guest;
    else if (over) persp = null;
    else if (localToAct.length > 0) persp = this.perspective !== null && localToAct.includes(this.perspective) ? this.perspective : localToAct[0]!;
    else if (localSeats.length === 1) persp = localSeats[0]!;
    else persp = game.hiddenInfo ? this.perspective : null;

    if (this.lingering(persp, over)) return;
    this.perspective = persp;

    const canAct = !over && persp !== null && sum.toAct.includes(persp);
    const view = guest !== undefined ? source.view(guest) : source.view(persp);
    const vsum = engine.summary(view);

    // Pass-the-device curtain for hidden-info pass-and-play.
    if (this.hiddenPassAndPlay && !over && persp !== null && this.revealedFor !== persp) {
      this.showCurtain(persp);
    } else if (this.hiddenPassAndPlay && !over && persp === null) {
      // Nobody local has had the device yet (a bot moves first): never show the omniscient view.
      this.showWaiting();
    } else {
      this.curtain.hidden = true;
      this.stage.hidden = false;
      this.ui.update(view, persp, canAct);
    }

    if (!over && this.wasOver) {
      // Rematch started.
      this.results?.close();
      this.results = null;
      if (this.resultsTimer) clearTimeout(this.resultsTimer);
      this.revealedFor = null;
      this.wasOver = false;
    }
    if (!canAct) {
      this.clearTitleAlert();
      // Moved before the "Your turn!" banner faded: don't leave it covering the next player's turn.
      this.stageWrap.querySelector('.turn-banner')?.remove();
      // Noted now, not when the board settles: a newer update may replace that timer, and the next turn needs its banner.
      this.prevTurnOwner = null;
      this.prevCanAct = false;
    }

    // Everything below tells the player what happened: hold it until the board has finished showing it.
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    const announce = () => {
      this.settleTimer = null;
      if (this.destroyed) return;
      this.renderStrip(vsum, persp);
      this.statusEl.textContent = vsum.status ?? (over ? 'Game over' : this.turnText(sum.toAct));
      this.statusEl.classList.toggle('my-turn', canAct);
      // Grab attention when the turn passes to someone on this device (not on every refresh of the same turn).
      const turnOwner = canAct && !vsum.quiet ? persp : null;
      if (turnOwner !== null && (this.prevTurnOwner !== turnOwner || !this.prevCanAct)) this.announceTurn(turnOwner);
      this.prevTurnOwner = turnOwner;
      this.prevCanAct = canAct;
      if (over && !this.wasOver) this.finish(sum.outcome!);
      this.wasOver = over;
    };
    const wait = this.curtain.hidden ? Math.min(MAX_SETTLE_MS, this.ui.settleMs?.() ?? 0) : 0;
    if (wait > 30) {
      this.statusEl.classList.remove('my-turn');
      this.settleTimer = setTimeout(announce, wait);
    } else announce();
  }

  /**
   * Hidden-info pass & play hand-over: keeps the player who just moved on their own view for a moment (input off)
   * so they see what happened, then lets the curtain come up. Returns true while it is holding.
   */
  private lingering(next: Seat | null, over: boolean): boolean {
    const cur = this.perspective;
    const handover = this.hiddenPassAndPlay && !over && cur !== null && next !== null && next !== cur && this.revealedFor === cur;
    if (!handover) {
      this.endLinger();
      return false;
    }
    if (this.lingerDone) return false;
    const view = this.opts.source.view(cur);
    const sum = this.opts.game.engine.summary(view);
    if (!sum.lingerMs) return false;
    if (!this.lingerTimer) {
      this.lingerTimer = setTimeout(() => {
        this.lingerTimer = null;
        this.lingerDone = true;
        this.refresh();
        this.lingerDone = false;
      }, sum.lingerMs);
    }
    this.ui.update(view, cur, false);
    this.renderStrip(sum, cur);
    this.prevTurnOwner = null;
    this.prevCanAct = false;
    this.statusEl.classList.remove('my-turn');
    this.stageWrap.querySelector('.turn-banner')?.remove();
    return true;
  }

  private endLinger(): void {
    if (this.lingerTimer) clearTimeout(this.lingerTimer);
    this.lingerTimer = null;
  }

  /** "Your turn!" banner, sound, vibration and a tab-title alert when the page is in the background. */
  private announceTurn(seat: Seat): void {
    const { players, localSeats } = this.opts;
    const solo = localSeats.length === 1;
    // Pass & play with hidden info already shows the pass-the-device curtain: no extra banner there.
    if (!this.hiddenPassAndPlay) {
      const banner = h('div', { class: 'turn-banner', text: solo ? 'Your turn!' : `${players[seat]?.name ?? 'Next'}'s turn!` });
      banner.style.setProperty('--ink', this.opts.game.seatColor?.(seat, players.length) ?? seatColor(seat));
      this.stageWrap.querySelector('.turn-banner')?.remove();
      this.stageWrap.append(banner);
      if (this.bannerTimer) clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => banner.remove(), 1500);
    }
    sfx.play('turn');
    try {
      navigator.vibrate?.([70, 50, 70]);
    } catch {
      /* not supported */
    }
    if (document.hidden && solo) {
      this.titleAlert = true;
      document.title = '● Your turn · ' + this.baseTitle;
    }
  }

  private clearTitleAlert(): void {
    if (!this.titleAlert) return;
    this.titleAlert = false;
    document.title = this.baseTitle;
  }

  private turnText(toAct: Seat[]): string {
    if (toAct.length === 0) return '';
    if (toAct.length > 1) return 'Everyone plays';
    const p = this.opts.players[toAct[0]!];
    if (!p) return '';
    if (this.opts.localSeats.length === 1 && this.opts.localSeats[0] === p.seat) return 'Your turn';
    return `${p.name}'s turn`;
  }

  private showCurtain(seat: Seat): void {
    const p = this.opts.players[seat]!;
    this.stage.hidden = true;
    this.curtain.hidden = false;
    const btn = h('button', {
      class: 'btn big primary',
      text: `I'm ${p.name}, show my hand`,
      attrs: { type: 'button' },
      on: {
        click: () => {
          this.revealedFor = seat;
          sfx.play('click');
          this.refresh();
        },
      },
    });
    const name = h('b', { text: p.name });
    name.style.color = this.opts.game.seatColor?.(seat, this.opts.players.length) ?? seatColor(seat);
    this.curtain.replaceChildren(h('div', { class: 'curtain-card' }, h('p', { class: 'curtain-big' }, 'Pass the device to ', name), h('p', { class: 'dim', text: 'Everyone else: no peeking!' }), btn));
    setTimeout(() => btn.focus(), 30);
  }

  private showWaiting(): void {
    this.stage.hidden = true;
    this.curtain.hidden = false;
    this.curtain.replaceChildren(h('div', { class: 'curtain-card' }, h('p', { class: 'curtain-big', text: 'Waiting for the computer…' })));
  }

  private renderStrip(sum: ViewSummary, persp: Seat | null): void {
    const { players, localSeats } = this.opts;
    this.stripEl.replaceChildren(
      ...players.map((p) => {
        const active = sum.toAct.includes(p.seat) && !sum.outcome;
        const won = sum.outcome?.winners.includes(p.seat);
        const chip = h(
          'div',
          { class: `chip${active ? ' active' : ''}${won ? ' won' : ''}${p.seat === persp ? ' me' : ''}` },
          h('span', { class: 'chip-name', text: p.name + (localSeats.length === 1 && localSeats[0] === p.seat ? ' (you)' : '') + (p.kind === 'bot' ? ' 🤖' : '') }),
          sum.scores && sum.scores[p.seat] !== undefined ? h('span', { class: 'chip-score', text: String(sum.scores[p.seat]) }) : null,
        );
        chip.style.setProperty('--ink', this.opts.game.seatColor?.(p.seat, players.length) ?? seatColor(p.seat));
        return chip;
      }),
    );
  }

  private finish(outcome: Outcome): void {
    const { players, localSeats } = this.opts;
    const iWon = outcome.winners.some((s) => localSeats.includes(s));
    const allLocalHumans = localSeats.length === players.filter((p) => p.kind === 'human').length && localSeats.length > 1;
    sfx.play(outcome.winners.length === 0 ? 'turn' : iWon || allLocalHumans ? 'win' : 'lose');
    this.resultsTimer = setTimeout(() => this.showResults(outcome), 1100);
  }

  private showResults(outcome: Outcome): void {
    if (this.destroyed) return;
    const { players, localSeats } = this.opts;
    let title: string;
    if (outcome.winners.length === 0) title = "It's a draw";
    else if (outcome.winners.length > 1) title = `Shared win: ${outcome.winners.map((s) => players[s]!.name).join(' & ')}`;
    else {
      const w = players[outcome.winners[0]!]!;
      title = localSeats.length === 1 ? (localSeats[0] === w.seat ? 'You win!' : `${w.name} wins`) : `${w.name} wins!`;
    }
    const buttons = this.opts.resultButtons();
    this.results = openModal({
      title,
      variant: 'small results',
      dismissible: true,
      body: [outcome.text ? h('p', { class: 'result-text', text: outcome.text }) : null, this.customResults(outcome), this.opts.resultNote ? h('p', { class: 'dim', text: this.opts.resultNote }) : null],
      footer: buttons.map((b) =>
        h('button', {
          class: `btn ${b.primary ? 'primary' : ''}`,
          text: b.label,
          attrs: { type: 'button' },
          on: {
            click: () => {
              this.results?.close();
              this.results = null;
              b.onClick();
            },
          },
        }),
      ),
      onClose: () => (this.results = null),
    });
  }

  private customResults(outcome: Outcome): HTMLElement | null {
    const g = this.opts.game;
    if (!g.renderResults) return null;
    try {
      const view = this.opts.source.view(this.opts.guestSeat ?? null);
      return g.renderResults({ view, outcome, players: this.opts.players, localSeats: this.opts.localSeats });
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  /** Three short tips over the first match of each game; the help dialog can bring them back. */
  private showTips(force = false): void {
    const tips = this.opts.game.tips;
    const key = `bg.tips.${this.opts.game.id}`;
    if (!tips?.length || (!force && readStore(key))) return;
    this.stageWrap.querySelector('.tips')?.remove();
    let i = 0;
    const text = h('p', { class: 'tips-text', attrs: { 'aria-live': 'polite' } });
    const count = h('span', { class: 'tips-count' });
    const next = h('button', { class: 'btn small primary', attrs: { type: 'button' } });
    const box = h('div', { class: 'tips', attrs: { role: 'note' } }, text, h('div', { class: 'tips-row' }, count, next));
    const show = () => {
      text.textContent = tips[i]!;
      count.textContent = `Tip ${i + 1} of ${tips.length}`;
      next.textContent = i === tips.length - 1 ? 'Got it' : 'Next';
    };
    next.addEventListener('click', () => {
      if (++i < tips.length) return show();
      writeStore(key, '1');
      box.remove();
    });
    show();
    this.stageWrap.append(box);
  }

  showRules(): void {
    const g = this.opts.game;
    const m = openModal({
      footer: g.tips?.length
        ? [h('button', { class: 'btn', text: 'Show the tips', attrs: { type: 'button' }, on: { click: () => (m.close(), this.showTips(true)) } })]
        : undefined, title: `How to play ${g.name}`, body: [h('ul', { class: 'rules' }, ...g.rules.map((r) => h('li', { text: r })))], transient: true });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.resultsTimer) clearTimeout(this.resultsTimer);
    this.results?.close();
    this.opts.source.onChange = null;
    window.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.endLinger();
    if (this.settleTimer) clearTimeout(this.settleTimer);
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.clearTitleAlert();
    if (this.opts.chat) this.opts.chat.onUnread = null;
    try {
      this.ui.destroy();
    } catch (e) {
      console.error(e);
    }
    this.el.remove();
  }
}

/** Adapts a MatchRunner to a MatchSource. */
export function runnerSource(r: import('./runner').MatchRunner): MatchSource {
  const src: MatchSource = {
    view: (seat) => r.view(seat),
    submit: (seat, a) => {
      if (!r.submit(seat, a)) sfx.play('error');
    },
    onChange: null,
  };
  const prev = r.onChange;
  r.onChange = () => {
    prev?.();
    src.onChange?.();
  };
  return src;
}

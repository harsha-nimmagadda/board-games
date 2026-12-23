/** Screen flow: home (game shelf), game page, local setup, local matches, and entry points to online rooms. */
import { GAMES, getGame } from '../games/registry';
import type { GameDef, PlayerInfo } from '../games/types';
import { BOT_LEVELS, hostGame, joinGame, NetError, normalizeCode, type BotLevel } from '../net';
import { seatColor } from '../board/colors';
import { closeAllModals, confirmDialog, openModal, type ModalHandle } from '../ui/dialog';
import { h } from '../ui/dom';
import { Installer } from '../ui/install';
import { clearToasts } from '../ui/toast';
import { MatchScreen, runnerSource } from './matchScreen';
import { OnlineRoom } from './online';
import { displayName, loadPrefs, savePrefs, type LocalSeatPref, type Prefs } from './prefs';
import { MatchRunner } from './runner';
import { setActiveGame } from './theme';
import { sfx } from './sfx';

const LEVEL_TEXT: Record<BotLevel, string> = { easy: 'Easy bot', normal: 'Normal bot', hard: 'Hard bot' };

export class App {
  prefs: Prefs = loadPrefs();
  private match: MatchScreen | null = null;
  private runner: MatchRunner | null = null;
  private room: OnlineRoom | null = null;
  private installer = new Installer();

  constructor(readonly root: HTMLElement) {}

  save(): void {
    savePrefs(this.prefs);
  }

  settingsFor(game: GameDef): unknown {
    return game.settings.parse(this.prefs.settings[game.id] ?? game.settings.defaults);
  }

  private stopAll(): void {
    closeAllModals();
    clearToasts();
    this.match?.destroy();
    this.match = null;
    this.runner?.stop();
    this.runner = null;
    this.room?.dispose();
    this.room = null;
  }

  /** Tear down whatever is running and show the home screen. */
  home(): void {
    this.stopAll();
    setActiveGame(null);
    this.renderHome();
  }

  private nameField(): HTMLElement {
    const name = h('input', {
      class: 'name-input',
      attrs: { type: 'text', maxlength: '20', placeholder: 'Your name', autocomplete: 'nickname', 'aria-label': 'Your name', enterkeyhint: 'done' },
    });
    name.value = this.prefs.name;
    name.addEventListener('input', () => {
      this.prefs.name = name.value.slice(0, 20);
      this.save();
    });
    return h('label', { class: 'field name-field' }, h('span', { class: 'field-label', text: 'Your name' }), name);
  }

  private renderHome(): void {
    const install = h('button', { class: 'btn small', text: '⤓ Install app', attrs: { type: 'button', hidden: '' }, on: { click: () => void this.installer.prompt() } });
    const syncInstall = () => (install.hidden = !this.installer.canInstall);
    this.installer.onChange = syncInstall;
    syncInstall();
    const mute = h('button', { class: 'btn small', attrs: { type: 'button' } });
    const syncMute = () => (mute.textContent = sfx.muted ? '🔇 Sound off' : '🔊 Sound on');
    syncMute();
    mute.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      syncMute();
    });
    const vol = h('input', { class: 'vol', attrs: { type: 'range', min: '0', max: '100', step: '5', 'aria-label': 'Volume' } });
    vol.value = String(Math.round(sfx.volume * 100));
    vol.addEventListener('input', () => sfx.setVolume(Number(vol.value) / 100));
    const cards = GAMES.map((g) =>
      h(
        'button',
        { class: 'card', attrs: { type: 'button' }, on: { click: () => this.gamePage(g) } },
        iconEl(g),
        h('span', { class: 'card-name', text: g.name }),
        h('span', { class: 'card-blurb', text: g.blurb }),
        h('span', { class: 'card-players', text: g.minPlayers === g.maxPlayers ? `${g.minPlayers} players` : `${g.minPlayers}–${g.maxPlayers} players` }),
      ),
    );
    const screen = h(
      'div',
      { class: 'screen home' },
      h('header', { class: 'home-head' }, h('h1', { class: 'logo', text: 'Board Games' }), h('p', { class: 'tagline', text: 'Ludo, Snakes & Ladders, Chess, Carrom and more. Play bots, pass and play, or online with friends.' })),
      h('div', { class: 'home-row' }, this.nameField(), h('button', { class: 'btn primary', text: 'Join a friend', attrs: { type: 'button' }, on: { click: () => this.joinDialog() } })),
      h('div', { class: 'shelf' }, ...cards),
      h('div', { class: 'home-row' }, mute, vol, install),
    );
    this.root.replaceChildren(screen);
  }

  // ---- game page ----------------------------------------------------------------------------

  gamePage(game: GameDef): void {
    this.stopAll();
    setActiveGame(game.id);
    const settingsBox = h('div', { class: 'game-settings' });
    const renderSettings = () =>
      settingsBox.replaceChildren(
        game.settings.form(
          () => this.settingsFor(game),
          (s) => {
            this.prefs.settings[game.id] = s;
            this.save();
            renderSettings();
          },
          false,
        ),
      );
    renderSettings();
    const big = (text: string, sub: string, onClick: () => void, cls = '') =>
      h('button', { class: `btn big ${cls}`, attrs: { type: 'button' }, on: { click: onClick } }, h('span', { class: 'big-main', text }), h('span', { class: 'big-sub', text: sub }));
    const screen = h(
      'div',
      { class: 'screen gamepage' },
      h('header', { class: 'mbar' }, h('button', { class: 'icon-btn', text: '←', attrs: { type: 'button', 'aria-label': 'Back' }, on: { click: () => this.home() } }), h('div', { class: 'mbar-title' }, h('h2', { text: game.name }))),
      h(
        'div',
        { class: 'gamepage-body' },
        h('div', { class: 'gamepage-top' }, game.renderHero ? game.renderHero() : iconEl(game)),
        h(
          'div',
          { class: 'menu' },
          ...(game.maxPlayers === 1
            ? [big('Play', 'Solo game', () => this.startLocal(game, [{ name: displayName(this.prefs), kind: 'human' }]), 'primary')]
            : [
                big('Play vs computer', 'You against bots', () => this.localSetup(game, 'bots'), 'primary'),
                big('Pass & play', `${game.minPlayers === game.maxPlayers ? game.minPlayers : `${Math.max(2, game.minPlayers)}–${game.maxPlayers}`} players on this device`, () => this.localSetup(game, 'pass')),
                big('Play online', 'Host a room and invite friends', () => void this.hostOnline(game)),
              ]),
        ),
        h('section', { class: 'panel' }, h('h3', { class: 'sub', text: 'Settings' }), settingsBox),
        h('section', { class: 'howto' }, h('h3', { class: 'sub', text: 'How to play' }), h('ul', { class: 'rules' }, ...game.rules.map((r) => h('li', { text: r })))),
      ),
    );
    this.root.replaceChildren(screen);
  }

  private localSetup(game: GameDef, mode: 'bots' | 'pass'): void {
    const me = displayName(this.prefs);
    const raw = this.prefs.seats[`${game.id}:${mode}`];
    const saved = Array.isArray(raw)
      ? raw.map((s): LocalSeatPref => ({
          name: typeof s?.name === 'string' ? s.name.slice(0, 20) : '',
          kind: s?.kind === 'human' || (BOT_LEVELS as string[]).includes(s?.kind) ? s.kind : mode === 'bots' ? 'normal' : 'human',
        }))
      : null;
    let seats: LocalSeatPref[] =
      saved && saved.length >= game.minPlayers && saved.length <= game.maxPlayers
        ? saved.map((s) => ({ ...s }))
        : mode === 'bots'
          ? [{ name: me, kind: 'human' }, ...Array.from({ length: Math.max(1, game.minPlayers - 1) }, () => ({ name: '', kind: 'normal' as const }))]
          : Array.from({ length: Math.max(2, game.minPlayers) }, (_, i) => ({ name: i === 0 ? me : '', kind: 'human' as const }));
    seats[0] = { ...seats[0]!, name: seats[0]!.kind === 'human' ? me : seats[0]!.name };
    const list = h('div', { class: 'seat-list' });
    const err = h('p', { class: 'error', attrs: { hidden: '', role: 'alert' } });
    const render = () => {
      list.replaceChildren(
        ...seats.map((s, i) => {
          const name = h('input', { class: 'seat-name', attrs: { type: 'text', maxlength: '20', placeholder: s.kind === 'human' ? `Player ${i + 1}` : `Bot ${i + 1}`, 'aria-label': `Seat ${i + 1} name` } });
          name.value = s.name;
          name.style.color = game.seatColor?.(i, seats.length) ?? seatColor(i);
          name.addEventListener('input', () => (s.name = name.value));
          const kind = h(
            'select',
            { class: 'seat-kind', attrs: { 'aria-label': `Seat ${i + 1} player` } },
            h('option', { text: 'Human', attrs: { value: 'human' } }),
            ...BOT_LEVELS.map((l) => h('option', { text: LEVEL_TEXT[l], attrs: { value: l } })),
          );
          kind.value = s.kind;
          kind.addEventListener('change', () => {
            s.kind = kind.value as LocalSeatPref['kind'];
            render();
          });
          const del = h('button', { class: 'btn tiny', text: '✕', attrs: { type: 'button', 'aria-label': 'Remove seat' }, on: { click: () => ((seats = seats.filter((x) => x !== s)), render()) } });
          del.disabled = seats.length <= game.minPlayers;
          const dot = h('i', { class: 'ink-dot' });
          dot.style.background = game.seatColor?.(i, seats.length) ?? seatColor(i);
          return h('div', { class: 'seat' }, dot, name, kind, del);
        }),
      );
      add.disabled = seats.length >= game.maxPlayers;
    };
    const add = h('button', {
      class: 'btn small',
      text: '+ Add player',
      attrs: { type: 'button' },
      on: { click: () => (seats.push({ name: '', kind: mode === 'bots' ? 'normal' : 'human' }), render()) },
    });
    render();
    const m: ModalHandle = openModal({
      title: mode === 'bots' ? 'Play vs computer' : 'Pass & play',
      variant: 'small',
      body: [h('p', { class: 'dim', text: game.settings.summary(this.settingsFor(game)) }), list, add, err],
      footer: [
        h('button', {
          class: 'btn primary',
          text: 'Start',
          attrs: { type: 'button' },
          on: {
            click: () => {
              if (!seats.some((s) => s.kind === 'human')) {
                err.textContent = 'Someone has to play! Make at least one seat Human.';
                err.hidden = false;
                return;
              }
              this.prefs.seats[`${game.id}:${mode}`] = seats.map((s) => ({ ...s }));
              if (seats[0]!.kind === 'human' && seats[0]!.name.trim()) this.prefs.name = seats[0]!.name.trim().slice(0, 20);
              this.save();
              m.close();
              this.startLocal(game, seats);
            },
          },
        }),
      ],
    });
  }

  startLocal(game: GameDef, seats: LocalSeatPref[]): void {
    this.stopAll();
    const players: PlayerInfo[] = seats.map((s, i) => ({
      seat: i,
      name: s.name.trim().slice(0, 20) || (s.kind === 'human' ? `Player ${i + 1}` : `Bot ${i + 1}`),
      kind: s.kind === 'human' ? 'human' : 'bot',
      botLevel: s.kind === 'human' ? undefined : s.kind,
    }));
    const settings = this.settingsFor(game);
    const runner = new MatchRunner(game, players, settings);
    this.runner = runner;
    const localSeats = players.filter((p) => p.kind === 'human').map((p) => p.seat);
    this.match = new MatchScreen({
      root: this.root,
      game,
      players,
      settings,
      localSeats,
      source: runnerSource(runner),
      onBack: () => {
        if (runner.over) return this.gamePage(game);
        void confirmDialog({ title: 'Quit this match?', ok: 'Quit', cancel: 'Keep playing', danger: true }).then((yes) => {
          if (yes) this.gamePage(game);
        });
      },
      resultButtons: () => [
        { label: 'Menu', onClick: () => this.gamePage(game) },
        { label: 'Play again', primary: true, onClick: () => runner.restart() },
      ],
    });
  }

  // ---- online -------------------------------------------------------------------------------

  joinDialog(prefill = ''): void {
    const name = h('input', { class: 'name-input', attrs: { type: 'text', maxlength: '20', placeholder: 'Your name', autocomplete: 'nickname' } });
    name.value = this.prefs.name;
    const code = h('input', { class: 'code-input', attrs: { type: 'text', maxlength: '9', placeholder: 'ABC123', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code' } });
    code.value = prefill;
    const err = h('p', { class: 'error', attrs: { hidden: '', role: 'alert' } });
    const go = () => {
      const c = normalizeCode(code.value);
      if (!c) {
        err.textContent = 'Room codes are 6 letters/numbers.';
        err.hidden = false;
        code.focus();
        return;
      }
      this.prefs.name = name.value.trim().slice(0, 20);
      this.save();
      m.close();
      void this.joinOnline(c);
    };
    const form = h(
      'form',
      { class: 'join-form', on: { submit: (e) => (e.preventDefault(), go()) } },
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Name' }), name),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Room code' }), code),
      err,
      h('button', { attrs: { type: 'submit', hidden: '' } }),
    );
    const m = openModal({
      title: 'Join a friend',
      variant: 'small',
      body: [form],
      footer: [h('button', { class: 'btn primary', text: 'Join', attrs: { type: 'button' }, on: { click: go } })],
      initialFocus: () => (name.value ? code : name),
    });
    code.addEventListener('input', () => {
      const pos = code.selectionStart;
      code.value = code.value.toUpperCase();
      code.setSelectionRange(pos, pos);
    });
  }

  private busy(title: string): ModalHandle {
    return openModal({ title, variant: 'small', dismissible: false, body: [h('div', { class: 'spinner', attrs: { 'aria-hidden': 'true' } })] });
  }

  async alert(title: string, text: string): Promise<void> {
    await confirmDialog({ title, text, ok: 'OK' });
  }

  async hostOnline(game: GameDef): Promise<void> {
    const wait = this.busy('Opening a room…');
    try {
      const session = await hostGame(displayName(this.prefs), game.id, this.settingsFor(game) as Record<string, unknown>);
      wait.close();
      this.enterRoom(new OnlineRoom(this, session, null));
    } catch (e) {
      wait.close();
      await this.alert('Could not host', e instanceof Error ? e.message : String(e));
    }
  }

  async joinOnline(code: string): Promise<void> {
    const wait = this.busy(`Joining ${code}…`);
    try {
      const session = await joinGame(code, displayName(this.prefs));
      wait.close();
      if (!getGame(session.lobby.game)) {
        session.leave();
        await this.alert('Could not join', 'The host is playing a game this version does not have. Refresh the page to update, then try again.');
        return;
      }
      this.enterRoom(new OnlineRoom(this, null, session));
    } catch (e) {
      wait.close();
      const msg = e instanceof NetError || e instanceof Error ? e.message : String(e);
      await this.alert('Could not join', msg);
    }
  }

  private enterRoom(room: OnlineRoom): void {
    this.stopAll();
    this.room = room;
    room.showLobby();
  }
}

export function iconEl(g: GameDef): HTMLElement {
  const wrap = h('span', { class: 'card-icon', attrs: { 'aria-hidden': 'true' } });
  wrap.innerHTML = `<svg viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round">${g.icon}</svg>`;
  return wrap;
}

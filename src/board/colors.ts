/** One accent colour per seat (name tags, chips, chat). Index = seat. Up to 8 seats. */
export const SEAT = [
  { name: 'Gold', ink: '#f5b82e' },
  { name: 'Sky', ink: '#38bdf8' },
  { name: 'Rose', ink: '#fb7185' },
  { name: 'Mint', ink: '#34d399' },
  { name: 'Violet', ink: '#a78bfa' },
  { name: 'Orange', ink: '#fb923c' },
  { name: 'Pink', ink: '#f472b6' },
  { name: 'Lime', ink: '#a3e635' },
] as const;

export const seatColor = (seat: number): string => SEAT[seat % SEAT.length]!.ink;
export const seatName = (seat: number): string => SEAT[seat % SEAT.length]!.name;

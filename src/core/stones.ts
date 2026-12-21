import { ResonanceStoneDef, StoneId } from './types';

export const RESONANCE_STONES: readonly ResonanceStoneDef[] = [
  {
    id: 1,
    name: 'Root Stone',
    color: '#E85D4A',
    glowColor: '#FF8E7A',
    shape: 'circle',
    numberKey: '1',
    letterKey: 'A',
    xNorm: 0.08,
    elevationPx: 0,
    ariaDescription: 'Resonance Stone 1, Circle, Low Root, Keys 1 or A',
  },
  {
    id: 2,
    name: 'Second Stone',
    color: '#EE9638',
    glowColor: '#FFB969',
    shape: 'triangle',
    numberKey: '2',
    letterKey: 'S',
    xNorm: 0.22,
    elevationPx: 6,
    ariaDescription: 'Resonance Stone 2, Triangle, Second Degree, Keys 2 or S',
  },
  {
    id: 3,
    name: 'Third Stone',
    color: '#E6C645',
    glowColor: '#F9E179',
    shape: 'square',
    numberKey: '3',
    letterKey: 'D',
    xNorm: 0.36,
    elevationPx: 12,
    ariaDescription: 'Resonance Stone 3, Square, Third Degree, Keys 3 or D',
  },
  {
    id: 4,
    name: 'Fourth Stone',
    color: '#47BA72',
    glowColor: '#7BE3A0',
    shape: 'diamond',
    numberKey: '4',
    letterKey: 'F',
    xNorm: 0.50,
    elevationPx: 18,
    ariaDescription: 'Resonance Stone 4, Diamond, Fourth Degree, Keys 4 or F',
  },
  {
    id: 5,
    name: 'Fifth Stone',
    color: '#34B0C4',
    glowColor: '#6EDAEB',
    shape: 'pentagon',
    numberKey: '5',
    letterKey: 'G',
    xNorm: 0.64,
    elevationPx: 24,
    ariaDescription: 'Resonance Stone 5, Pentagon, Fifth Degree, Keys 5 or G',
  },
  {
    id: 6,
    name: 'Sixth Stone',
    color: '#4B82E8',
    glowColor: '#82AEFF',
    shape: 'hexagon',
    numberKey: '6',
    letterKey: 'H',
    xNorm: 0.78,
    elevationPx: 30,
    ariaDescription: 'Resonance Stone 6, Hexagon, Sixth Degree, Keys 6 or H',
  },
  {
    id: 7,
    name: 'Crown Stone',
    color: '#C86399',
    glowColor: '#EE95C4',
    shape: 'star',
    numberKey: '7',
    letterKey: 'J',
    xNorm: 0.92,
    elevationPx: 36,
    ariaDescription: 'Resonance Stone 7, Seven-Point Star, Seventh Degree, Keys 7 or J',
  },
] as const;

export function getStoneDef(id: StoneId): ResonanceStoneDef {
  return RESONANCE_STONES[id - 1];
}

/**
 * Maps keyboard event key values to a StoneId (1..7).
 * Supports both number row 1-7 and home row A S D F G H J.
 */
export function keyToStoneId(key: string, allowLetterKeys: boolean = true): StoneId | null {
  switch (key) {
    case '1':
      return 1;
    case '2':
      return 2;
    case '3':
      return 3;
    case '4':
      return 4;
    case '5':
      return 5;
    case '6':
      return 6;
    case '7':
      return 7;
    default:
      break;
  }
  if (!allowLetterKeys) return null;
  switch (key.toUpperCase()) {
    case 'A':
      return 1;
    case 'S':
      return 2;
    case 'D':
      return 3;
    case 'F':
      return 4;
    case 'G':
      return 5;
    case 'H':
      return 6;
    case 'J':
      return 7;
    default:
      return null;
  }
}

import { generateCave } from './cave';
import { generateDungeon } from './dungeon';
import { generateRegion } from './region';
import { generateHouse, generateTavern, generateVillage } from './settlement';
import type { GeneratorKind, GenParams, GenResult } from './types';

export type { GeneratorKind, GenParams, GenResult } from './types';

export const GENERATORS: { kind: GeneratorKind; name: string; description: string; squareOnly: boolean }[] = [
  { kind: 'dungeon', name: 'Masmorra', description: 'Salas ligadas por corredores, com paredes, portas e mobília.', squareOnly: false },
  { kind: 'cave', name: 'Caverna', description: 'Túneis irregulares de terra com poças d’água e rochas.', squareOnly: false },
  { kind: 'region', name: 'Região', description: 'Campo aberto com lagos, matas e uma estrada.', squareOnly: false },
  { kind: 'village', name: 'Vila', description: 'Praça com feira, ruas, taverna, capela e casas mobiliadas.', squareOnly: true },
  { kind: 'tavern', name: 'Taverna', description: 'Salão com balcão, cozinha, despensa e quartos de hóspedes.', squareOnly: true },
  { kind: 'house', name: 'Casa', description: 'Casa mobiliada com quintal. O tamanho acompanha o do mapa.', squareOnly: true },
];

export function generate(kind: GeneratorKind, p: GenParams): GenResult {
  if (kind === 'dungeon') return generateDungeon(p);
  if (kind === 'cave') return generateCave(p);
  if (kind === 'village') return generateVillage(p);
  if (kind === 'tavern') return generateTavern(p);
  if (kind === 'house') return generateHouse(p);
  return generateRegion(p);
}

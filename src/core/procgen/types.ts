import type { MapPath } from '../doc/paths';
import type { Point } from '../grid/GridSystem';

export type GeneratorKind = 'dungeon' | 'cave' | 'region' | 'village' | 'tavern' | 'house';

export interface GenObject { asset: string; x: number; y: number; rot: number; scale: number }

/** Resultado de um gerador: o documento é substituído por isto num único passo do histórico. */
export interface GenResult {
  /** Terreno de cada célula, linha a linha (cols × rows). */
  terrain: Uint8Array;
  walls: { a: Point; b: Point; kind: 'wall' | 'door'; style?: string }[];
  objects: GenObject[];
  /** Estradas à mão livre, por cima do terreno. */
  paths?: Omit<MapPath, 'id'>[];
}

export interface GenParams {
  cols: number;
  rows: number;
  cellSize: number;
  seed: number;
  /** Grid hexagonal. A masmorra e a caverna funcionam nele; construções precisam de grid quadrado. */
  hex: boolean;
  /** Centro da célula no mundo (o grid hexagonal desloca as linhas). */
  center(col: number, row: number): Point;
  /** Células em que pode haver chão (gerar só uma área com contorno irregular). Só a caverna usa. */
  mask?(col: number, row: number): boolean;
}

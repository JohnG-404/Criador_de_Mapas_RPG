import { HexGrid } from '../grid/HexGrid';
import type { GridKind, GridSystem } from '../grid/GridSystem';
import { SquareGrid } from '../grid/SquareGrid';
import { ItemLayer, newId } from './ItemLayer';
import { registerCustomAssets, type CustomAsset, type MapLink, type MapObject, type Note, type Token } from './objects';
import { TerrainLayer } from './TerrainLayer';
import { ELEV_ZERO, hasRelief } from './elevation';
import type { WallSegment } from './walls';
import { InitiativeStore } from './initiative';
import { AmbientStore } from './lighting';
import type { MapPath } from './paths';
import type { MapLabel } from './labels';
import { WeatherStore } from './effects';
import { SoundStore } from './sound';
import { SheetStore } from './layers';

export interface NewMapOptions {
  name: string;
  gridKind: GridKind;
  cols: number;
  rows: number;
  /** Terreno inicial (id). */
  fill: number;
  /** Metros por célula (só informativo por enquanto). */
  cellMeters: number;
}

export const DEFAULT_CELL_PX = 32;
export const FOG_CLEAR = 0;
export const FOG_HIDDEN = 1;

/** O mapa em edição: fonte da verdade, sem dependência de renderização. */
export class MapDocument {
  readonly grid: GridSystem;
  readonly terrain: TerrainLayer;
  /** Camadas de objetos e de terreno: as básicas e as criadas pelo mestre (ver layers.ts). */
  readonly sheets: SheetStore;
  /** Estradas e rios à mão livre, por cima do terreno (ver paths.ts). */
  readonly paths = new ItemLayer<MapPath>();
  readonly walls = new ItemLayer<WallSegment>();
  readonly objects = new ItemLayer<MapObject>();
  readonly tokens = new ItemLayer<Token>();
  readonly notes = new ItemLayer<Note>();
  /** Nomes de salas, ruas e regiões, que os jogadores também veem (ver labels.ts). */
  readonly labels = new ItemLayer<MapLabel>();
  /** Passagens para outros mapas da campanha. */
  readonly links = new ItemLayer<MapLink>();
  /** Id estável do mapa dentro da campanha (as passagens apontam para ele). */
  id = newId('m');
  /** Imagens importadas usadas pelos objetos deste mapa. */
  readonly assets = new ItemLayer<CustomAsset>();
  /** Imagem de fundo (mapa pronto importado): chave em `assets`. Aparece onde não há terreno. */
  background: string | null = null;
  /** Névoa de guerra: 1 = escondido dos jogadores, 0 = visível. Começa toda visível. */
  readonly fog: TerrainLayer;
  /** Altura de cada célula (ver elevation.ts). Começa toda no nível 0. */
  readonly elevation: TerrainLayer;
  /** Ordem de iniciativa do combate (ver initiative.ts). */
  readonly initiative = new InitiativeStore();
  /** Luz ambiente (ver lighting.ts). Começa clara. */
  readonly ambient = new AmbientStore();
  /** Chuva, névoa do clima e água (ver effects.ts). Começa com tempo limpo. */
  readonly weather = new WeatherStore();
  /** Som ambiente (ver sound.ts). Começa em silêncio. */
  readonly sound = new SoundStore();

  constructor(readonly options: NewMapOptions) {
    const { gridKind, cols, rows } = options;
    this.grid = gridKind === 'hex' ? new HexGrid(cols, rows, DEFAULT_CELL_PX) : new SquareGrid(cols, rows, DEFAULT_CELL_PX);
    this.terrain = new TerrainLayer(cols, rows, options.fill);
    this.sheets = new SheetStore(this.terrain);
    this.fog = new TerrainLayer(cols, rows, FOG_CLEAR);
    this.elevation = new TerrainLayer(cols, rows, ELEV_ZERO);
    this.assets.onChange(() => registerCustomAssets(this.assets.all()));
  }
}

/** Mapa recém-criado, sem nada desenhado. */
export function isBlankMap(d: MapDocument): boolean {
  if (d.paths.size || d.walls.size || d.objects.size || d.tokens.size || d.notes.size || d.labels.size || d.links.size || d.background || !d.sheets.plain || hasRelief(d.elevation)) return false;
  return d.terrain.toArray().every((v) => v === d.options.fill) && d.fog.toArray().every((v) => v === 0);
}

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Editor, EditorState } from '../editor/Editor';
import type { HoldMenu } from '../render/MapView';
import { MenuPopup, type MenuItem } from './shell/Menu';

/** Distância (px) entre o dedo e o menu, para o dedo não cobrir a primeira opção. */
const GAP = 40;

/** Menu do toque longo no mapa: girar, duplicar e apagar o que está ali, ou colar num espaço vazio. */
export function ItemMenu({ editor, state, menu, onClose }: {
  editor: Editor;
  state: EditorState;
  menu: HoldMenu;
  onClose: (focus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  /** O fantasma da cópia nasce ao lado do dedo; sem mouse, ele não segue ninguém até o próximo toque. */
  const placeHere = (start: () => boolean, beside: boolean) => {
    editor.hover(menu.at);
    if (start() && beside) editor.nudgePaste({ x: 1, y: 1 });
    editor.hover(null);
  };

  const layer = state.selection?.layer;
  const items: MenuItem[] = [];
  if (menu.target) {
    if (menu.target === 'item' && (layer === 'objects' || layer === 'labels')) {
      items.push({ id: 'rotate', label: 'Girar 45°', icon: 'redo', keepOpen: true, onSelect: () => editor.rotateSelection(45) });
    }
    if (menu.target === 'area') {
      items.push({ id: 'turn', label: `Girar ${editor.turnStep}°`, icon: 'redo', keepOpen: true, onSelect: () => { editor.transform('cw'); } });
    }
    if (menu.target === 'area' || layer === 'objects') {
      items.push({ id: 'flip', label: 'Espelhar', icon: 'flip', keepOpen: true, onSelect: () => { editor.transform('flip-x'); } });
    }
    items.push(
      { id: 'duplicate', label: 'Duplicar', icon: 'layers', onSelect: () => placeHere(() => editor.duplicateSelection(), true) },
      { id: 'copy', label: 'Copiar', icon: 'scroll', onSelect: () => { editor.copySelection(); } },
    );
  }
  if (state.clipboard) items.push({ id: 'paste', label: 'Colar aqui', icon: 'quill', onSelect: () => placeHere(() => editor.startPaste(), false) });
  if (menu.target) items.push({ id: 'delete', label: 'Apagar', icon: 'close', danger: true, separatorBefore: true, onSelect: () => editor.deleteSelection() });

  const empty = !items.length;
  useLayoutEffect(() => {
    const m = ref.current;
    if (empty || !m) return;
    const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const { width, height } = m.getBoundingClientRect();
    // À direita do dedo; sem espaço, à esquerda. Sempre inteiro dentro da janela.
    const right = menu.x + GAP + width <= window.innerWidth - 4;
    const left = right ? menu.x + GAP : menu.x - GAP - width;
    setStyle({
      visibility: 'visible',
      left: Math.max(4, Math.min(left, window.innerWidth - width - 4)) / z,
      top: Math.max(4, Math.min(menu.y - 20, window.innerHeight - height - 4)) / z,
    });
  }, [menu, empty]);

  if (empty) return null;
  return (
    <MenuPopup
      items={items}
      menuRef={ref}
      className="item-menu"
      label={menu.target === 'area' ? 'Ações da área selecionada' : menu.target ? 'Ações do item' : 'Ações do mapa'}
      style={style}
      onClose={onClose}
    />
  );
}

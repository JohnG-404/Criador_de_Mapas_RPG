import { useEffect } from 'react';
import { TERRAINS } from '../core/doc/terrain';
import { stepLabelSize } from '../core/doc/labels';
import { TOOLS, type Editor } from '../editor/Editor';
import { getA11y } from './a11y/settings';

/** Atalhos de teclado do editor (ferramentas, terrenos, pincel, seleção e histórico). */
export function useShortcuts(editor: Editor, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) {
        if (!(t instanceof HTMLInputElement && (t.type === 'range' || t.type === 'checkbox'))) return;
      }
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+Alt+C e Ctrl+Alt+D abrem abas; e um texto marcado na página continua sendo copiado normalmente.
        const plain = !e.altKey && !e.shiftKey;
        if (plain && (key === 'c' || key === 'v' || key === 'd')) {
          if (key === 'c' && window.getSelection()?.toString()) return;
          const done = key === 'c' ? editor.copySelection() : key === 'v' ? editor.startPaste() : editor.duplicateSelection();
          if (done) e.preventDefault();
          return;
        }
        if (key === 'z' && !e.shiftKey) editor.undo();
        else if ((key === 'z' && e.shiftKey) || key === 'y') editor.redo();
        else if (key === 'a') editor.selectAll();
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) return;
      if (editor.getState().placing) {
        if (e.key === 'Escape') { editor.cancelPaste(); e.preventDefault(); return; }
        // Num botão com foco, Enter aperta o botão.
        if (e.key === 'Enter' && !(t instanceof HTMLButtonElement)) { editor.dropPaste(e.shiftKey); e.preventDefault(); return; }
      }
      // Acessibilidade: atalhos de uma tecla podem ser desligados (WCAG 2.1.4).
      if (!getA11y().letterShortcuts) {
        if (e.key === 'Escape') { editor.clearRuler(); if (editor.hasSelection) editor.clearSelection(); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.hasSelection) { editor.deleteSelection(); e.preventDefault(); }
        return;
      }
      // Com algo selecionado ou sendo colado, Shift+H e Shift+V espelham em vez de trocar de ferramenta.
      if (editor.canTransform) {
        const { placing, area } = editor.getState();
        const op = e.shiftKey && key === 'h' ? 'flip-x' : e.shiftKey && key === 'v' ? 'flip-y' : key === 'r' && (placing || area) ? (e.shiftKey ? 'ccw' : 'cw') : null;
        if (op) { editor.transform(op); e.preventDefault(); return; }
      }
      const tool = TOOLS.find((x) => x.key === key);
      if (tool) { editor.setTool(tool.id); e.preventDefault(); return; }
      const n = Number(e.key);
      if (n >= 1 && n <= TERRAINS.length) { editor.setTerrain(TERRAINS[n - 1].id); e.preventDefault(); return; }
      if (e.key === 'Escape') editor.clearRuler();
      const hasSelection = editor.hasSelection;
      if (e.key === '[' || e.key === ']') {
        const step = e.key === ']' ? 1 : -1;
        if (hasSelection) editor.resizeSelection(step);
        else if (editor.getState().tool === 'path') editor.stepPathWidth(step);
        else if (editor.getState().tool === 'label') editor.updateLabel({ size: stepLabelSize(editor.labelSize, step) });
        else editor.setBrushSize(editor.getState().brushSize + step);
        e.preventDefault();
        return;
      }
      if (!hasSelection) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { editor.deleteSelection(); e.preventDefault(); }
      else if (key === 'r') { editor.rotateSelection(e.shiftKey ? -15 : 15); e.preventDefault(); }
      else if (e.key === 'Escape') { editor.clearSelection(); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, enabled]);
}

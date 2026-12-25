import type { TransformOp } from '../core/tools/transform';
import type { Editor } from '../editor/Editor';
import { ToolIcon } from './toolIcons';

/** Nome, atalho e desenho de cada ação. O giro muda com o grid: 90° no quadrado, 60° no hexagonal. */
export function transformActions(step: number): { op: TransformOp; label: string; key: string; icon: string }[] {
  return [
    { op: 'ccw', label: `Girar ${step}° à esquerda`, key: 'Shift+R', icon: 'M4 4v5h5M4.6 9A8 8 0 1 1 4 13' },
    { op: 'cw', label: `Girar ${step}° à direita`, key: 'R', icon: 'M20 4v5h-5M19.4 9A8 8 0 1 0 20 13' },
    { op: 'flip-x', label: 'Espelhar na horizontal', key: 'Shift+H', icon: 'M12 3v18M9 7v10H3zM15 7v10h6z' },
    { op: 'flip-y', label: 'Espelhar na vertical', key: 'Shift+V', icon: 'M3 12h18M7 9h10V3zM7 15h10v6z' },
  ];
}

/** Girar e espelhar a seleção em área ou o que está sendo colado. */
export function TransformButtons({ editor }: { editor: Editor }) {
  return (
    <div className="row-buttons transform-buttons" role="group" aria-label="Girar e espelhar">
      {transformActions(editor.turnStep).map((a) => (
        <button key={a.op} aria-label={a.label} title={`${a.label} (${a.key})`} onClick={() => editor.transform(a.op)}>
          <ToolIcon d={a.icon} size={20} />
        </button>
      ))}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { TOOLS, type ToolId } from '../editor/Editor';
import { TOOL_TIPS, type FirstUse } from './firstUse';
import { TOOL_ICONS, ToolIcon } from './toolIcons';

/** Espera antes de mostrar: quem passa pelas ferramentas com as setas não gasta as dicas do caminho. */
const DELAY_MS = 500;

/** Dica curta no canto do mapa, na primeira vez que cada ferramenta é usada. */
export function ToolTip({ tool, firstUse, hidden, onSeen, onOff }: {
  tool: ToolId;
  firstUse: FirstUse;
  /** Algo está na frente do mapa (diálogo, folha do celular, vista 3D). */
  hidden: boolean;
  onSeen: (tool: ToolId) => void;
  onOff: () => void;
}) {
  const [shown, setShown] = useState<ToolId | null>(null);
  const waiting = firstUse.tips && !hidden && !firstUse.seen.includes(tool);
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;

  useEffect(() => { setShown((s) => (s === tool ? s : null)); }, [tool]);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => { setShown(tool); seenRef.current(tool); }, DELAY_MS);
    return () => window.clearTimeout(t);
  }, [tool, waiting]);

  const open = shown === tool && firstUse.tips && !hidden;
  return (
    // A região existe sempre, para o leitor de tela anunciar o que entra nela.
    <div className="tool-tip-area" role="status">
      {open && (
        <div className="tool-tip" data-testid="tool-tip">
          <p><strong><ToolIcon d={TOOL_ICONS[tool]} size={16} />{TOOLS.find((t) => t.id === tool)!.name}</strong>{TOOL_TIPS[tool]}</p>
          <div className="tool-tip-actions">
            <button onClick={onOff}>Desligar dicas</button>
            <button className="primary" onClick={() => setShown(null)}>Entendi</button>
          </div>
        </div>
      )}
    </div>
  );
}

import type { Editor } from '../../editor/Editor';
import type { Token } from '../../core/doc/objects';
import { condText, removeCond } from '../../core/sheets/effects';
import { ConditionIcon } from '../ConditionIcon';

/** Condições ativas do token com as rodadas que faltam. Com `editor` (mestre), um clique tira a condição. */
export function CondChips({ token, editor }: { token: Token; editor?: Editor }) {
  const s = token.sheet;
  return (
    <>
      {s?.conds?.map((c) => {
        const left = s.condInfo?.[c]?.rounds;
        const text = <><ConditionIcon name={c} />{c}{left ? ` (${left})` : ''}</>;
        if (!editor) return <span key={c} className="cond-chip">{text}</span>;
        return (
          <button key={c} className="cond-chip" title={`${condText(s, c)} Clique para tirar.`}
            aria-label={`Tirar ${c} de ${token.name}${left ? `, ${left} ${left === 1 ? 'rodada restante' : 'rodadas restantes'}` : ''}`}
            onClick={() => editor.updateSheets('Tirar condição', new Map([[token.id, removeCond(s, c)]]))}>{text} ×</button>
        );
      })}
    </>
  );
}

import { conditionIcon } from '../core/sheets/conditionIcons';

/** O mesmo desenho que aparece no token, ao lado do nome da condição. */
export function ConditionIcon({ name }: { name: string }) {
  return (
    <svg className="cond-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={conditionIcon(name)} />
    </svg>
  );
}

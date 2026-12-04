import { UiIcon } from '../icons';

/** Campo de busca no topo dos catálogos (terrenos, objetos, modelos de token). */
export function CatalogSearch({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="search-field catalog-search">
      <UiIcon name="search" size={15} />
      <input
        type="search"
        aria-label={label}
        placeholder={`${label}…`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange(''); } }}
      />
    </div>
  );
}

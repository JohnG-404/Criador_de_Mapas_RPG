import type { CustomToken } from '../../core/tokens/library';
import { TOKEN_ART_URLS } from '../../render/tokenArt';

/** Retrato redondo de um token de "Meus tokens": imagem própria, arte do modelo ou a inicial. */
export function TokenPortrait({ t }: { t: Pick<CustomToken, 'art' | 'template' | 'color' | 'name'> }) {
  const src = t.art ?? (t.template ? TOKEN_ART_URLS[t.template] : undefined);
  return src
    ? <img src={src} alt="" style={{ borderColor: t.color }} />
    : <span className="token-letter" style={{ background: t.color }} aria-hidden="true">{t.name.slice(0, 1).toUpperCase() || '?'}</span>;
}

import { UiIcon } from '../icons';

/** Miniatura de um mapa da campanha (ou um ícone, se o mapa ainda não foi aberto nesta sessão). */
export function MapThumb({ src }: { src?: string }) {
  return src
    ? <img className="map-thumb" src={src} alt="" />
    : <span className="map-thumb placeholder" aria-hidden="true"><UiIcon name="maps" size={18} /></span>;
}

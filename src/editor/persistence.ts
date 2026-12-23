import { campaignToJson, mapFileName, MAP_EXTENSION, parseCampaign, type Campaign } from '../core/doc/serialize';
import { desktopSaveBlob, isDesktop } from '../desktop';

interface SaveFilePicker {
  showSaveFilePicker?: (o: unknown) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
}

/** Baixa um arquivo (ou abre o "Salvar como" do sistema, onde o navegador permite). */
export async function saveBlob(blob: Blob, name: string, type: { description: string; accept: Record<string, string[]> }) {
  if (isDesktop()) return desktopSaveBlob(blob, name, type);
  const w = window as unknown as SaveFilePicker;
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: name, types: [type] });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return true;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return false;
      // Outros erros: cai no download comum.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** Salva o .rpgmap: um mapa só, ou a campanha inteira quando há mapas ligados. O nome vem do primeiro mapa. */
export function saveMapFile(c: Campaign) {
  return saveBlob(new Blob([campaignToJson(c)], { type: 'application/json' }), mapFileName(c.maps[0].options.name), {
    description: 'Mapa do Atlas Board',
    accept: { 'application/json': [MAP_EXTENSION] },
  });
}

export async function readMapFile(file: File): Promise<Campaign> {
  return parseCampaign(await file.text());
}

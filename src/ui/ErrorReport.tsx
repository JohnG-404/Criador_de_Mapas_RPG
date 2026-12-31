import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { recordError } from '../core/errorReport';

/** O texto à vista, para conferir antes de colar, e o botão que copia. */
function ReportBox({ text, children }: { text: string; children: ReactNode }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    void (async () => navigator.clipboard.writeText(text))().then(
      () => setCopied(true),
      () => { setCopied(false); area.current?.select(); },
    );
  };
  // Já copia ao abrir. Se o navegador não deixar sem um clique, sobra o botão.
  useEffect(copy, [text]);

  return (
    <>
      <p className="dialog-text" role="status" data-testid="report-status">
        {copied === null && 'Preparando…'}
        {copied === true && 'Copiado. Cole na conversa e conte o que você estava fazendo.'}
        {copied === false && 'Não consegui copiar sozinho. Use o botão ou copie o texto abaixo.'}
      </p>
      <textarea ref={area} className="report-text" aria-label="Texto do relatório" readOnly rows={12} value={text} />
      <p className="help">Nada é enviado. O texto não leva nomes de mapas ou tokens, e-mail, senhas nem chaves.</p>
      <div className="actions">
        {children}
        <button type="button" className="primary" onClick={copy}>Copiar</button>
      </div>
    </>
  );
}

export function ErrorReportDialog({ text, onClose }: { text: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="report-title">
      <h2 id="report-title">Relatório de erro</h2>
      <ReportBox text={text}>
        <button type="button" onClick={onClose}>Fechar</button>
      </ReportBox>
    </dialog>
  );
}

/** Se a tela inteira quebrar, o menu some junto: o botão do relatório fica aqui. */
export class CrashScreen extends Component<{ children: ReactNode; report: () => string }, { text: string | null }> {
  state = { text: null as string | null };

  componentDidCatch(error: unknown) {
    recordError('tela', error);
    this.setState({ text: this.props.report() });
  }

  static getDerivedStateFromError() {
    return { text: '' };
  }

  render() {
    if (this.state.text === null) return this.props.children;
    return (
      <main className="crash">
        <h1>O app travou</h1>
        <p>Recarregue a página para continuar. O mapa é salvo neste aparelho enquanto você desenha.</p>
        {this.state.text && (
          <ReportBox text={this.state.text}>
            <button type="button" onClick={() => location.reload()}>Recarregar</button>
          </ReportBox>
        )}
      </main>
    );
  }
}

import { useState, type FormEvent } from 'react';
import type { GuestDoor } from '../../online/door';
import type { DiceTable } from '../../table/DiceTable';

/** Tela do jogador antes de entrar na sala: diz o nome, pede para entrar e espera o mestre. */
export function JoinCard({ door, dice, offline }: { door: GuestDoor; dice: DiceTable; offline: boolean }) {
  const [name, setName] = useState(dice.name);
  const { status } = door;
  const waiting = status === 'sent' || status === 'wait';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    dice.setName(name);
    if (dice.name) door.knock(dice.name);
  };
  return (
    <div className="join-screen">
      <form className="join-card" onSubmit={submit} data-testid="join-card">
        <h1>Sala do mestre</h1>
        {offline && <p role="alert">Sem conexão com a sala. Confira a internet; tentaremos de novo.</p>}
        <p role="status">
          {status === 'sent' ? `Chamando o mestre, ${dice.name}… Se demorar, veja com ele se a sala está aberta e se o link é o mais recente.`
            : status === 'wait' ? `Pedido enviado, ${dice.name}. Espere o mestre aceitar você.`
            : status === 'no' ? 'O mestre não aceitou o seu pedido.'
            : status === 'out' ? 'O mestre tirou você da sala.'
            : 'Diga o seu nome para o mestre saber quem está entrando.'}
        </p>
        {!waiting && (
          <>
            <label>
              <span>Seu nome</span>
              <input className="text-input" value={name} maxLength={24} required autoComplete="nickname" placeholder="Ex.: Ana" onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" className="primary" disabled={!name.trim()}>{status === 'ask' ? 'Pedir para entrar' : 'Pedir de novo'}</button>
          </>
        )}
      </form>
    </div>
  );
}

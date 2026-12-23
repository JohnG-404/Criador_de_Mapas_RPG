import { useSyncExternalStore } from 'react';
import type { HostDoor } from '../../online/door';
import type { SeatTable } from '../../online/seats';
import type { Editor } from '../../editor/Editor';

/** Quem está pedindo para entrar na sala (no mapa e dentro da janela Sala online). */
export function DoorRequests({ door }: { door: HostDoor }) {
  useSyncExternalStore(door.subscribe, door.getVersion);
  return (
    <div role="region" aria-label="Pedidos para entrar" aria-live="polite">
      {door.waiting.map((p) => (
        <div className="move-request" key={p.id} data-testid="door-request">
          <span><strong>{p.name}</strong> quer entrar na sala</span>
          <button type="button" className="primary" onClick={() => door.accept(p.id)} aria-label={`Aceitar ${p.name} na sala`}>Aceitar</button>
          <button type="button" onClick={() => door.refuse(p.id)} aria-label={`Recusar ${p.name}`}>Recusar</button>
        </div>
      ))}
    </div>
  );
}

/** Pedidos de movimento esperando o mestre (modo "Com aprovação"). */
export function MoveRequests({ seats, editor }: { seats: SeatTable; editor: Editor }) {
  useSyncExternalStore(seats.subscribe, seats.getVersion);
  const doc = editor.playerDoc;
  return (
    <div role="region" aria-label="Pedidos de movimento" aria-live="polite">
      {seats.requests.map((r) => {
        const t = doc.tokens.get(r.token);
        const who = seats.seats.find((s) => s.id === r.seat)?.name ?? 'Jogador';
        const from = t && doc.grid.worldToCell(t);
        const to = doc.grid.worldToCell(r);
        const n = from && to ? Math.max(1, Math.round(doc.grid.distance(from, to))) : 0;
        return (
          <div className="move-request" key={r.seat} data-testid="move-request">
            <span><strong>{who}</strong> quer mover {t?.name ?? 'o personagem'}{n ? ` (${n} ${n === 1 ? 'célula' : 'células'})` : ''}</span>
            <button className="primary" onClick={() => seats.answer(r.seat, true)} aria-label={`Permitir o movimento de ${who}`}>Permitir</button>
            <button onClick={() => seats.answer(r.seat, false)} aria-label={`Recusar o movimento de ${who}`}>Recusar</button>
          </div>
        );
      })}
    </div>
  );
}

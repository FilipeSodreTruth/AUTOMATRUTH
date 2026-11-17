"use client";

import { useState } from 'react';
import { Button } from '@/components/ui';

export type ImageCorrectionOptions = {
  referenceSlot: string;
};

export function ImageCorrectionForm({
  reason, onReason, busy, onConfirm, onCancel, references = [],
}: {
  reason: string;
  onReason: (value: string) => void;
  busy: boolean;
  onConfirm: (options: ImageCorrectionOptions) => void;
  onCancel: () => void;
  references?: { slot: string; label: string | null; publicUrl: string | null }[];
  imageEditing?: boolean;
}) {
  const [showOptions, setShowOptions] = useState(false);
  const [referenceSlot, setReferenceSlot] = useState('');
  const fieldStyle = { borderColor: 'var(--line)', background: 'var(--panel)', color: 'var(--ink)' };

  return (
    <div data-lightbox-ignore className="mt-1 space-y-3 rounded-card border p-3 text-xs" style={fieldStyle}>
      <label className="block space-y-2">
        <span className="font-medium">O que você quer mudar?</span>
        <textarea
          aria-label="Pedido de correção"
          value={reason}
          onChange={event => onReason(event.target.value)}
          rows={3}
          maxLength={2000}
          disabled={busy}
          autoFocus
          placeholder="Ex.: deixe as pernas justas."
          className="w-full resize-y rounded-control border p-2"
          style={fieldStyle}
        />
      </label>

      <div className="flex items-center gap-3">
        <Button
          variant="primary"
          className="h-8 flex-1 px-2 text-xs"
          disabled={busy}
          onClick={() => onConfirm({ referenceSlot })}
        >
          {busy ? 'Enviando...' : 'Corrigir'}
        </Button>
        <button type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>

      {references.length > 0 && (
        <div className="border-t pt-2" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            disabled={busy}
            aria-expanded={showOptions}
            onClick={() => setShowOptions(!showOptions)}
            className="text-left underline underline-offset-2"
            style={{ color: 'var(--muted)' }}
          >
            Mais opções{referenceSlot ? ' (1)' : ''}
          </button>

          {showOptions && (
            <div className="mt-3 space-y-3">
              {references.length > 0 && (
                <label className="block space-y-1">
                  <span>Copiar um detalhe de outra foto (opcional)</span>
                  <select
                    aria-label="Referência para a correção"
                    className="w-full rounded-control border p-2"
                    style={fieldStyle}
                    disabled={busy}
                    value={referenceSlot}
                    onChange={event => setReferenceSlot(event.target.value)}
                  >
                    <option value="">Não usar outra foto</option>
                    {references.map(ref => <option key={ref.slot} value={ref.slot}>{ref.label || ref.slot}</option>)}
                  </select>
                  <span className="block" style={{ color: 'var(--muted)' }}>
                    Ex.: copiar o recorte das costas da foto “Avaliações”. Diga no pedido qual detalhe copiar.
                  </span>
                </label>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';

/** Direct JSON source view/edit for an asset, beside the field editors. */
export function SourceEditor<T extends object>({ value, onApply, label }: {
  value: T;
  onApply: (next: T) => void;
  label: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const shown = text ?? JSON.stringify(value, null, 2);
  const dirty = text !== null && text !== JSON.stringify(value, null, 2);
  return (
    <div>
      <div className="row">
        <span className="card-meta">{label} · canonical JSON source</span>
        <span className="inline-actions">
          {dirty && <button onClick={() => { setText(null); setError(''); }}>Revert</button>}
          <button className="primary" disabled={!dirty} onClick={() => {
            try {
              const parsed = JSON.parse(shown) as T;
              if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                throw new Error('Source must be a JSON object.');
              }
              onApply(parsed);
              setText(null);
              setError('');
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}>Apply source</button>
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      <textarea className="source-text" rows={24} value={shown} spellCheck={false}
        aria-label={`${label} JSON source`}
        onChange={(e) => setText(e.target.value)} />
      <p className="hint">Edits apply to the canonical asset. Unknown fields are preserved; ids should stay stable so links and sessions keep working.</p>
    </div>
  );
}

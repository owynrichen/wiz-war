type ManualVerification = {
  verified_by: string | null;
  verified_at: string | null;
  notes: string | null;
  verifyPath: string | null;
};

export type AssetMetadata = {
  id: string;
  card_id: string;
  name: string;
  school: string | null;
  cost: number | null;
  canonical_text: string | null;
  imagePath: string | null;
  modelPath?: string | null;
  frontTexturePath?: string | null;
  backTexturePath?: string | null;
  source: string | null;
  verified_at: string;
  manualVerification: ManualVerification;
};

type Props = {
  value: AssetMetadata;
  onChange: (next: AssetMetadata) => void;
};

function updateField<K extends keyof AssetMetadata>(value: AssetMetadata, key: K, next: AssetMetadata[K]) {
  return { ...value, [key]: next };
}

function updateManual(value: AssetMetadata, key: keyof ManualVerification, next: string | null) {
  return {
    ...value,
    manualVerification: {
      ...value.manualVerification,
      [key]: next,
    },
  };
}

export default function MetadataEditor({ value, onChange }: Props) {
  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <label>
        <div>Name</div>
        <input value={value.name} onChange={(e) => onChange(updateField(value, 'name', e.target.value))} />
      </label>

      <label>
        <div>School</div>
        <input value={value.school ?? ''} onChange={(e) => onChange(updateField(value, 'school', e.target.value || null))} />
      </label>

      <label>
        <div>Cost</div>
        <input
          type="number"
          value={value.cost ?? ''}
          onChange={(e) => onChange(updateField(value, 'cost', e.target.value === '' ? null : Number(e.target.value)))}
        />
      </label>

      <label>
        <div>Canonical Text</div>
        <textarea
          rows={5}
          value={value.canonical_text ?? ''}
          onChange={(e) => onChange(updateField(value, 'canonical_text', e.target.value || null))}
        />
      </label>

      <label>
        <div>Verified By</div>
        <input
          value={value.manualVerification.verified_by ?? ''}
          onChange={(e) => onChange(updateManual(value, 'verified_by', e.target.value || null))}
        />
      </label>

      <label>
        <div>Notes</div>
        <textarea
          rows={3}
          value={value.manualVerification.notes ?? ''}
          onChange={(e) => onChange(updateManual(value, 'notes', e.target.value || null))}
        />
      </label>
    </section>
  );
}

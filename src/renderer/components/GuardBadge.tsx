import { useGuard } from '../state/guard-context';

/** Top-bar pill: is the AI block on, is internet cut? Opens the Réglages. */
export function GuardBadge({ onOpenSettings }: { onOpenSettings(): void }) {
  const { status } = useGuard();
  if (!status) return null;
  const [icon, label, kind] = status.examUntil ? ['🌐', 'Internet coupé', 'exam']
    : status.aiBlock === 'on' ? ['🛡', 'IA bloquée', 'on']
      : status.aiBlock === 'partial' ? ['🛡', 'Blocage à mettre à jour', 'partial']
        : ['', "Bloquer l'IA", 'off'];
  return (
    <button type="button" className={`guard-badge guard-badge-${kind}`} onClick={onOpenSettings}>
      {icon && <span aria-hidden="true">{icon} </span>}{label}
    </button>
  );
}

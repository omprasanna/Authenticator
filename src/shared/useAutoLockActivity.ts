import { useEffect } from 'react';
import { touchVaultActivity } from './vault-store';

/**
 * Keeps the auto-lock inactivity timer fresh while the user actively interacts
 * with an unlocked encrypted vault UI (throttled inside touchVaultActivity).
 */
export function useAutoLockActivity(active: boolean): void {
  useEffect(() => {
    if (!active) return;

    const onActivity = () => {
      void touchVaultActivity();
    };

    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [active]);
}

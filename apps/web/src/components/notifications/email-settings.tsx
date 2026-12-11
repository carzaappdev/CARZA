'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { saveEmailPreference } from '@/lib/actions/push';

/**
 * Settings → Notifications: whether Carza emails you about your Marketplace activity (a dealer's
 * reply, test drives, offers). Emails about the account itself are not part of this switch.
 */
export function EmailSettings({ initialOff }: { initialOff: boolean }) {
  const [off, setOff] = useState(initialOff);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-start justify-between gap-4 border-t pt-4">
      <div>
        <p id="activity-email" className="text-sm font-medium">
          Email me about messages, test drives and offers
        </p>
        <p className="text-muted-foreground text-sm">
          Sent when an alert couldn’t reach you on a device. Emails about your account, like a
          decision on a dealership application, are always sent.
        </p>
      </div>
      <Switch
        aria-labelledby="activity-email"
        checked={!off}
        disabled={pending}
        onCheckedChange={(on) =>
          startTransition(async () => {
            const result = await saveEmailPreference({ off: !on });
            if (!result.ok) return void toast.error(result.error.message);
            setOff(!on);
          })
        }
      />
    </div>
  );
}

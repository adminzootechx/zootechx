'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { setRoleModuleAction } from '@/server/actions/settings';

interface Cell { role: string; byDefault: boolean; enabled: boolean }

export function AccessGrid({
  roles,
  modules,
}: {
  roles: Array<{ role: string; label: string }>;
  modules: Array<{ key: string; label: string; cells: Cell[] }>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const toggle = (role: string, module: string, enabled: boolean) => {
    startTransition(async () => {
      const res = await setRoleModuleAction(role, module, enabled);
      if (!res.ok) {
        toast({ title: 'Could not change access', description: res.error, variant: 'error' });
        return;
      }
      router.refresh();
    });
  };

  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-4 py-3 font-medium">Module</th>
              {roles.map((r) => (
                <th key={r.role} className="px-4 py-3 text-center font-medium">{r.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <tr key={m.key} className="border-b last:border-0">
                <td className="px-4 py-3 font-medium">{m.label}</td>
                {m.cells.map((c) => (
                  <td key={c.role} className="px-4 py-3 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <Switch
                        aria-label={`${m.label} for ${roles.find((r) => r.role === c.role)?.label}`}
                        checked={c.enabled}
                        disabled={pending}
                        onCheckedChange={(on) => toggle(c.role, m.key, on)}
                      />
                      {!c.byDefault && (
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Extra</span>
                      )}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

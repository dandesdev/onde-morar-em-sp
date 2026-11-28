// A promise-based confirm() rendered with shadcn's AlertDialog (see components/ConfirmHost.tsx).
import { create } from "zustand";

export interface ConfirmReq { title: string; body?: string; ok?: string; cancel?: string; danger?: boolean; resolve: (v: boolean) => void }

export const useConfirm = create<{ req: ConfirmReq | null }>(() => ({ req: null }));

export function confirmDialog(o: Omit<ConfirmReq, "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirm.getState().req?.resolve(false);
    useConfirm.setState({ req: { ...o, resolve } });
  });
}

declare global {
  namespace App {
    interface Locals {
      correlationId: string;
      session: { id: string; userId: string; expiresAt: Date } | null;
      user: {
        id: string;
        name: string;
        email: string;
        role?: string;
        status?: string;
        mfaEnrolled?: boolean;
        mfaRequired?: boolean;
        workforceProfile?: 'external_technician' | 'supplier_coordinator';
        /** R5: present only for a finance_admin with the active back-office capability. */
        backOffice?: { approvedEditsNeedOwner: boolean; seesWorkerPay: boolean };
      } | null;
    }
  }
}
export {};

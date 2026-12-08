import { LoginBackdrop } from './backdrop';
import { Wordmark } from '@/components/layout/wordmark';

/** The sign-in screen's two-panel layout. */
export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    /*
      One surface, edge to edge — no inset round the outside, no seam down the
      middle. The brand side takes whatever width is going; the form side is
      capped, because a sign-in form adrift in half a wide monitor looks lost.
      At 1500px it used to be 352px of content sitting in a 797px column.
    */
    <div className="flex min-h-screen bg-background">
      <div className="relative isolate hidden flex-1 flex-col justify-between overflow-hidden bg-primary p-10 text-primary-foreground lg:flex xl:p-14">
        <LoginBackdrop />

        {/* The panel turns light in dark mode, so the logo turns dark with it. */}
        <div>
          <Wordmark tone="light" height={24} className="dark:hidden" />
          <Wordmark tone="dark" height={24} className="hidden dark:block" />
        </div>

        <div className="max-w-md">
          <h1 className="display text-[2rem] xl:text-[2.25rem]">
            Leads to invoices, without the paperwork in between
          </h1>
          <p className="mt-4 text-sm text-primary-foreground/85">
            Pipeline, delivery and marketing in one place — plus GST-correct
            billing that takes a client and an amount and does the rest.
          </p>
        </div>

        {/* Keeps the headline centred in the panel. */}
        <div aria-hidden />
      </div>

      <div className="flex w-full shrink-0 flex-col items-center justify-center bg-background px-6 py-12 lg:w-[44%] lg:max-w-[36rem] lg:px-10 xl:px-14">
        <div className="w-full max-w-[23rem]">
          {/* The brand panel is hidden on a phone, so the mark belongs here. */}
          <Wordmark height={24} className="mb-8 lg:hidden dark:hidden" />
          <Wordmark tone="light" height={24} className="mb-8 hidden dark:block dark:lg:hidden" />

          <h2 className="display text-[1.75rem]">{title}</h2>
          {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}

          {children}
        </div>
      </div>
    </div>
  );
}

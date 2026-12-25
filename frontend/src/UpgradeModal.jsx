import React from 'react';

/**
 * Centered modal overlay prompting free-trial users to upgrade to Pro via WhatsApp
 * and refresh their Clerk-backed subscription status.
 */
export default function UpgradeModal({
    isOpen,
    onClose,
    used = 0,
    limit = 25,
    onRefreshPlan,
    isRefreshing = false
}) {
    if (!isOpen) return null;

    const whatsappHref =
        'https://wa.me/91XXXXXXXXXX?text=Hi%2C%20I%20just%20completed%20my%20TallyFlow%20AI%20free%20trial%20and%20want%20to%20upgrade%20to%20Pro%20for%20my%20CA%20firm.';

    const isLimitReached = used >= limit;
    const remaining = Math.max(0, limit - used);

    const features = [
        '500+ to Unlimited GST invoices/month',
        'Batch TallyPrime XML export (HSN, GST slabs & Round-off)',
        'Direct WhatsApp onboarding & format support'
    ];

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="upgrade-modal-title"
            onClick={onClose}
        >
            <div
                className="bg-white w-full max-w-[460px] rounded-xl border border-slate-200 shadow-xl p-6 md:p-7"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Top Row: Icon badge + Close button */}
                <div className="flex items-start justify-between mb-4">
                    <div className="w-10 h-10 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center">
                        <svg
                            className="w-5 h-5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <path d="m9 15 2 2 4-4" />
                        </svg>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close upgrade modal"
                        className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg p-1.5 leading-none transition-colors text-lg"
                    >
                        ×
                    </button>
                </div>

                {/* Status Pill */}
                <div className="mb-3">
                    <span className="inline-flex items-center px-2.5 py-1 rounded bg-slate-100 border border-slate-200 text-slate-600 text-xs font-medium">
                        {isLimitReached
                            ? `Free Trial Completed • ${used} / ${limit} Invoices`
                            : `Free Trial • ${used} / ${limit} Invoices Used`}
                    </span>
                </div>

                {/* Headline */}
                <h2
                    id="upgrade-modal-title"
                    className="text-xl font-semibold text-slate-900 tracking-tight mb-2"
                >
                    Ready to automate your firm&apos;s monthly GST bills?
                </h2>

                {/* Subtitle */}
                <p className="text-sm text-slate-600 mb-5 leading-relaxed">
                    {isLimitReached
                        ? `You've used all ${limit} free trial invoices. Upgrade for higher monthly volume, batch TallyPrime XML export, and direct WhatsApp support.`
                        : `You have ${remaining} free trial invoices remaining. Upgrade anytime for higher monthly volume and direct WhatsApp support.`}
                </p>

                {/* 3-Point Checklist Inset Card */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 mb-6 space-y-2.5">
                    {features.map((feature) => (
                        <div key={feature} className="flex items-center gap-2.5 text-sm text-slate-700">
                            <svg
                                className="w-4 h-4 text-emerald-600 shrink-0"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <polyline points="20 6 9 17 4 12" />
                            </svg>
                            <span>{feature}</span>
                        </div>
                    ))}
                </div>

                {/* Primary CTA Button */}
                <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors shadow-sm"
                >
                    <svg
                        className="w-5 h-5 fill-current shrink-0"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                    >
                        <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.46 0 .1 5.36.1 11.96c0 2.11.55 4.17 1.6 5.98L0 24l6.23-1.63a11.93 11.93 0 0 0 5.83 1.49h.01c6.6 0 11.96-5.36 11.96-11.96 0-3.19-1.24-6.19-3.51-8.42zM12.07 21.84h-.01a9.9 9.9 0 0 1-5.05-1.38l-.36-.21-3.7.97.99-3.6-.24-.37a9.89 9.89 0 0 1-1.51-5.29c0-5.47 4.45-9.92 9.93-9.92 2.65 0 5.14 1.03 7.01 2.91a9.85 9.85 0 0 1 2.9 7.01c0 5.47-4.45 9.92-9.96 9.92zm5.44-7.43c-.3-.15-1.76-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.87 1.22 3.07c.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35z" />
                    </svg>
                    <span>Upgrade via WhatsApp</span>
                </a>

                {/* Footer Actions */}
                <div className="mt-4 text-center space-y-2">
                    <button
                        type="button"
                        onClick={onRefreshPlan}
                        disabled={isRefreshing}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 disabled:opacity-60 disabled:cursor-wait transition-colors"
                    >
                        {isRefreshing
                            ? 'Checking subscription status...'
                            : 'Already paid? Refresh to activate Pro plan'}
                    </button>
                    <p className="text-xs text-slate-400">
                        Starting at ₹999/month • Instant activation.
                    </p>
                </div>
            </div>
        </div>
    );
}

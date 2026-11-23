import React, { useState, useEffect } from 'react';

/**
 * Ensures payload explicitly forces verification state to 'verified'.
 */
export const createApprovedPayload = (currentInvoice) => {
    return {
        ...currentInvoice,
        verificationState: 'verified',
        verification_state: 'verified'
    };
};

/**
 * Finds the next invoice needing review from the queue, or null if empty.
 */
export const getNextReviewInvoice = (invoices = [], currentId) => {
    const queue = invoices.filter(i => i.verificationState === 'needs_review' || i.verification_state === 'needs_review');
    const currentIndex = queue.findIndex(i => i.id === currentId);
    if (currentIndex !== -1 && currentIndex + 1 < queue.length) {
        return queue[currentIndex + 1];
    }
    const remaining = queue.filter(i => i.id !== currentId);
    return remaining.length > 0 ? remaining[0] : null;
};

/**
 * Helper: Safely parse a numeric value with fallback to 0.
 */
const defaultSafeNum = (val) => parseFloat(val) || 0;

/**
 * Helper: Default INR Currency Formatter
 */
const defaultFormatINR = (val) => {
    const num = parseFloat(val || 0);
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * Section D: Tax Allocation & Math Check Component
 * Provides editable inputs for CGST, SGST, IGST, and Round-Off.
 * Dynamically recalculates Final Payable Total, compares with printed_grand_total,
 * and clears math mismatch warnings when balanced.
 */
export function TaxAllocationSection({
    activeReviewInvoice,
    onTaxChange,
    onTotalAmountChange,
    onSaveChanges,
    isSaving = false,
    formatINR = defaultFormatINR,
    safeNum = defaultSafeNum,
    activeHoverSection,
    setActiveHoverSection,
    onVerificationChange,
    onApproveAndNext
}) {
    if (!activeReviewInvoice) return null;

    // Local verificationState and mathDifference state for dynamic UI unlocking
    const [localVerificationState, setLocalVerificationState] = useState(
        activeReviewInvoice?.verificationState || activeReviewInvoice?.verification_state || 'needs_review'
    );
    const [localMathDifference, setLocalMathDifference] = useState(
        activeReviewInvoice?.mathDifference ?? activeReviewInvoice?.math_difference ?? 0
    );

    // 1. Add a useEffect hook that listens to changes in the editable math states
    useEffect(() => {
        if (!activeReviewInvoice) return;

        const taxableAmount = Number(activeReviewInvoice.taxableAmount ?? activeReviewInvoice.total_taxable ?? 0);
        const cgst = Number(activeReviewInvoice.taxBreakdown?.cgst ?? activeReviewInvoice.total_cgst ?? 0);
        const sgst = Number(activeReviewInvoice.taxBreakdown?.sgst ?? activeReviewInvoice.total_sgst ?? 0);
        const igst = Number(activeReviewInvoice.taxBreakdown?.igst ?? activeReviewInvoice.total_igst ?? 0);
        const roundoffAmount = Number(activeReviewInvoice.roundoffAmount ?? activeReviewInvoice.round_off ?? 0);

        // 2. Automatically calculate the new sum
        const calculatedTotal = Number((taxableAmount + cgst + sgst + igst + roundoffAmount).toFixed(2));

        // 3. Update the totalAmount (or finalPayableTotal) state to match this calculatedTotal
        if (onTotalAmountChange && Math.abs(safeNum(activeReviewInvoice.totalAmount) - calculatedTotal) > 0.001) {
            onTotalAmountChange(calculatedTotal);
        }
        activeReviewInvoice.totalAmount = calculatedTotal;
        activeReviewInvoice.finalPayableTotal = calculatedTotal;
        activeReviewInvoice.grand_total = calculatedTotal;

        // 4. Compare this calculatedTotal against original printed_grand_total extracted from document.
        // Account for Javascript floating-point math: Math.abs(calculatedTotal - printed_grand_total) <= 0.10
        const rawPrinted = activeReviewInvoice.printed_grand_total ?? activeReviewInvoice.printedGrandTotal;
        const printed_grand_total = (rawPrinted !== null && rawPrinted !== undefined && rawPrinted !== '')
            ? safeNum(rawPrinted)
            : null;

        const target = (printed_grand_total !== null && printed_grand_total > 0) ? printed_grand_total : calculatedTotal;
        const diff = Math.abs(calculatedTotal - target);
        const isBalanced = diff <= 0.10;

        // 5. The Critical Fix: If math now balances, dynamically set local verificationState to 'valid'
        // and set mathDifference to 0 to make red warning disappear and enable "Approve & Next".
        if (isBalanced) {
            setLocalVerificationState('valid');
            setLocalMathDifference(0);
            activeReviewInvoice.verificationState = 'valid';
            activeReviewInvoice.verification_state = 'verified';
            activeReviewInvoice.mathDifference = 0;
            activeReviewInvoice.math_difference = 0;
            if (onVerificationChange) {
                onVerificationChange({ verificationState: 'valid', mathDifference: 0 });
            }
        } else {
            setLocalVerificationState('needs_review');
            const roundedDiff = Number(diff.toFixed(2));
            setLocalMathDifference(roundedDiff);
            activeReviewInvoice.verificationState = 'needs_review';
            activeReviewInvoice.mathDifference = roundedDiff;
            activeReviewInvoice.math_difference = roundedDiff;
            if (onVerificationChange) {
                onVerificationChange({ verificationState: 'needs_review', mathDifference: roundedDiff });
            }
        }
    }, [
        activeReviewInvoice?.taxBreakdown?.cgst,
        activeReviewInvoice?.taxBreakdown?.sgst,
        activeReviewInvoice?.taxBreakdown?.igst,
        activeReviewInvoice?.roundoffAmount,
        activeReviewInvoice?.round_off,
        activeReviewInvoice?.taxableAmount,
        activeReviewInvoice?.total_taxable,
        activeReviewInvoice?.printed_grand_total,
        activeReviewInvoice?.printedGrandTotal
    ]);

    const cgst = safeNum(activeReviewInvoice.taxBreakdown?.cgst ?? activeReviewInvoice.total_cgst);
    const sgst = safeNum(activeReviewInvoice.taxBreakdown?.sgst ?? activeReviewInvoice.total_sgst);
    const igst = safeNum(activeReviewInvoice.taxBreakdown?.igst ?? activeReviewInvoice.total_igst);
    const roundOff = safeNum(activeReviewInvoice.roundoffAmount ?? activeReviewInvoice.round_off);
    const taxable = safeNum(activeReviewInvoice.taxableAmount ?? activeReviewInvoice.total_taxable);

    const computedTotalTax = Number((cgst + sgst + igst).toFixed(2));
    const computedNetTotal = Number((taxable + computedTotalTax + roundOff).toFixed(2));

    const targetPrintedTotal = activeReviewInvoice.printed_grand_total
        ? safeNum(activeReviewInvoice.printed_grand_total)
        : (activeReviewInvoice.printedGrandTotal ? safeNum(activeReviewInvoice.printedGrandTotal) : null);

    const isMathBalanced = localVerificationState === 'valid' ||
        localVerificationState === 'verified' ||
        localMathDifference === 0 ||
        activeReviewInvoice.verificationState === 'valid' ||
        activeReviewInvoice.verificationState === 'verified' ||
        activeReviewInvoice.mathDifference === 0 ||
        (targetPrintedTotal !== null && targetPrintedTotal > 0
            ? Math.abs(computedNetTotal - targetPrintedTotal) < 0.1
            : Math.abs(computedNetTotal - safeNum(activeReviewInvoice.totalAmount)) < 0.1);

    const hasMathMismatch = !isMathBalanced;

    return (
        <div
            onMouseEnter={() => setActiveHoverSection && setActiveHoverSection('tax')}
            onMouseLeave={() => setActiveHoverSection && setActiveHoverSection(null)}
            className={`p-4 rounded-xl border transition-all ${
                activeHoverSection === 'tax'
                    ? 'bg-amber-50/60 border-amber-300 shadow-md ring-2 ring-amber-400/30'
                    : 'bg-white border-slate-200/80 shadow-xs hover:border-slate-300'
            }`}
        >
            {/* Header */}
            <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-amber-600">calculate</span>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Section D: Tax Allocation & Math Check
                    </h4>
                </div>
                {targetPrintedTotal !== null && targetPrintedTotal > 0 && (
                    <div className="text-[11px] font-mono text-slate-500">
                        Printed Target: <span className="font-bold text-slate-900">{formatINR(targetPrintedTotal)}</span>
                    </div>
                )}
            </div>

            {/* Editable Tax Inputs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono mb-2.5">
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-[10px] text-slate-500 block font-sans font-medium mb-1">CGST</span>
                    <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 text-xs"
                        value={activeReviewInvoice.taxBreakdown?.cgst ?? ''}
                        onChange={(e) => onTaxChange('cgst', e.target.value)}
                    />
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-[10px] text-slate-500 block font-sans font-medium mb-1">SGST</span>
                    <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 text-xs"
                        value={activeReviewInvoice.taxBreakdown?.sgst ?? ''}
                        onChange={(e) => onTaxChange('sgst', e.target.value)}
                    />
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-[10px] text-slate-500 block font-sans font-medium mb-1">IGST</span>
                    <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 text-xs"
                        value={activeReviewInvoice.taxBreakdown?.igst ?? ''}
                        onChange={(e) => onTaxChange('igst', e.target.value)}
                    />
                </div>
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                    <span className="text-[10px] text-slate-500 block font-sans font-medium mb-1">Round-Off</span>
                    <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 text-xs"
                        value={activeReviewInvoice.roundoffAmount ?? ''}
                        onChange={(e) => onTaxChange('round_off', e.target.value)}
                    />
                </div>
            </div>

            {/* Dynamic Formula Breakdown Bar */}
            <div className="bg-slate-100/90 px-3 py-2 rounded-lg border border-slate-200 mb-2.5 flex items-center justify-between text-[11px] font-mono text-slate-600">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span>Taxable ({formatINR(taxable)})</span>
                    <span>+</span>
                    <span>Taxes ({formatINR(computedTotalTax)})</span>
                    <span>{roundOff >= 0 ? '+' : ''}</span>
                    <span>RoundOff ({formatINR(roundOff)})</span>
                </div>
                <div className="font-bold text-slate-900">
                    = {formatINR(computedNetTotal)}
                </div>
            </div>

            {/* Final Payable Total & Save Changes Block */}
            <div className="bg-blue-50 border border-blue-200 text-slate-900 p-3 rounded-lg flex items-center justify-between font-mono">
                <div>
                    <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider block font-sans">
                        Final Payable Total
                    </span>
                    <input
                        type="number"
                        step="0.01"
                        className="w-36 bg-white border border-blue-300 rounded px-2 py-1 text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 mt-1"
                        value={activeReviewInvoice.totalAmount ?? ''}
                        onChange={(e) => onTotalAmountChange ? onTotalAmountChange(e.target.value) : onTaxChange('totalAmount', e.target.value)}
                    />
                </div>
                <div className="text-right font-sans">
                    {onSaveChanges && (
                        <button
                            type="button"
                            onClick={onSaveChanges}
                            disabled={isSaving}
                            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 mb-1 ml-auto"
                        >
                            <span className={`material-symbols-outlined text-[16px] ${isSaving ? 'animate-spin' : ''}`}>
                                {isSaving ? 'sync' : 'save'}
                            </span>
                            {isSaving ? 'Saving...' : 'Save Changes'}
                        </button>
                    )}
                    {onApproveAndNext && (
                        <button
                            type="button"
                            onClick={onApproveAndNext}
                            disabled={hasMathMismatch}
                            className={`px-4 py-1.5 rounded-lg text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5 ml-auto mb-1 ${
                                hasMathMismatch
                                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed opacity-60'
                                    : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                            }`}
                        >
                            <span className="material-symbols-outlined text-[16px]">check_circle</span>
                            <span>Approve & Next</span>
                        </button>
                    )}
                    {!hasMathMismatch ? (
                        <span className="text-[11px] font-semibold text-emerald-700 flex items-center justify-end gap-1 px-1 mt-1">
                            <span className="material-symbols-outlined text-[14px]">check_circle</span> Math Verified
                        </span>
                    ) : (
                        <span className="text-[11px] font-bold text-rose-600 flex items-center justify-end gap-1 px-1 mt-1">
                            <span className="material-symbols-outlined text-[14px]">warning</span>
                            Math Mismatch: Expected {formatINR(targetPrintedTotal || computedNetTotal)}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

/**
 * Default export for AuditReview
 */
export default function AuditReview(props) {
    return <TaxAllocationSection {...props} />;
}

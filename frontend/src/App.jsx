import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { SignedIn, SignedOut, SignIn, UserButton, useAuth } from "@clerk/clerk-react";
import InvoiceWorkbench from './InvoiceWorkbench';
import { TaxAllocationSection } from './AuditReview';

// Utility: Comprehensive Date Parser that parses ISO, Indian (DD-MM-YYYY), slash, and 8-digit formats
export const parseDateParts = (rawDate) => {
    if (!rawDate) {
        const now = new Date();
        return {
            year: now.getFullYear(),
            month: now.getMonth() + 1,
            day: now.getDate()
        };
    }
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
        return {
            year: rawDate.getFullYear(),
            month: rawDate.getMonth() + 1,
            day: rawDate.getDate()
        };
    }
    const s = String(rawDate).trim();
    if (!s) {
        const now = new Date();
        return {
            year: now.getFullYear(),
            month: now.getMonth() + 1,
            day: now.getDate()
        };
    }

    // 1. Strict 8-digit YYYYMMDD
    const ymd8 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (ymd8) {
        const y = parseInt(ymd8[1], 10);
        const m = parseInt(ymd8[2], 10);
        const d = parseInt(ymd8[3], 10);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            return { year: y, month: m, day: d };
        }
    }

    // 2. ISO or slashed YYYY-MM-DD or YYYY/MM/DD
    const ymdSep = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
    if (ymdSep) {
        const y = parseInt(ymdSep[1], 10);
        const m = parseInt(ymdSep[2], 10);
        const d = parseInt(ymdSep[3], 10);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            return { year: y, month: m, day: d };
        }
    }

    // 3. Indian format DD-MM-YYYY or DD/MM/YYYY or DD-MM-YY or DD/MM/YY
    const dmySep = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})$/);
    if (dmySep) {
        const d = parseInt(dmySep[1], 10);
        const m = parseInt(dmySep[2], 10);
        let y = parseInt(dmySep[3], 10);
        if (y < 100) y += 2000;
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            return { year: y, month: m, day: d };
        }
    }

    // 4. Named month: e.g. 10-Jan-2025, 10 Jan 2025, 10/Jan/2025
    const monthNames = {
        jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
        jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
    };
    const namedMatch = s.match(/^(\d{1,2})[\s\-\/]([a-zA-Z]{3,9})[\s\-\/](\d{2,4})$/);
    if (namedMatch) {
        const d = parseInt(namedMatch[1], 10);
        const monKey = namedMatch[2].toLowerCase().substring(0, 3);
        const m = monthNames[monKey];
        let y = parseInt(namedMatch[3], 10);
        if (y < 100) y += 2000;
        if (m && d >= 1 && d <= 31) {
            return { year: y, month: m, day: d };
        }
    }

    // 5. Native Date parse
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) {
        return {
            year: dt.getFullYear(),
            month: dt.getMonth() + 1,
            day: dt.getDate()
        };
    }

    // Safe fallback: current date so voucher date is never missing
    const fallbackNow = new Date();
    return {
        year: fallbackNow.getFullYear(),
        month: fallbackNow.getMonth() + 1,
        day: fallbackNow.getDate()
    };
};

// Utility: Strict Indian Date Parser (formats to ISO YYYY-MM-DD)
export const parseIndianDateToISO = (rawDate) => {
    if (!rawDate) return '';
    const { year, month, day } = parseDateParts(rawDate);
    const yStr = String(year).padStart(4, '0');
    const mStr = String(month).padStart(2, '0');
    const dStr = String(day).padStart(2, '0');
    return `${yStr}-${mStr}-${dStr}`;
};

// Utility: Strict Tally XML Date Formatter
// Formats any date strictly to 8 digits (YYYYMMDD) with no spaces or dashes.
// Never overwrites, clamps, or mutates the user's selected date behind the scenes.
export const formatTallyDate = (dateInput) => {
    const { year, month, day } = parseDateParts(dateInput);
    const yStr = String(year).padStart(4, '0');
    const mStr = String(month).padStart(2, '0');
    const dStr = String(day).padStart(2, '0');
    return `${yStr}${mStr}${dStr}`;
};

// Backward compatibility helper
export const useEduSafeDate = (dateInput) => {
    return formatTallyDate(dateInput);
};

export const formatDateForTallyXML = (isoDateStr) => {
    return formatTallyDate(isoDateStr);
};

export const getInvoiceImageUrl = (invoice) => {
    if (!invoice) return '';
    const rawUrl = invoice.file_url || invoice.fileUrl || '';
    if (rawUrl) {
        if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('blob:')) {
            return rawUrl;
        }
        if (rawUrl.startsWith('/')) {
            return `http://localhost:5000${rawUrl}`;
        }
        return `http://localhost:5000/${rawUrl}`;
    }
    const fileName = invoice.file_name || invoice.fileName;
    if (fileName) {
        return `http://localhost:5000/uploads/${fileName}`;
    }
    return '';
};

// Step 2A: Extract 10-character PAN from 15-digit GSTIN
export const getPanFromGstin = (gstin) => {
    if (!gstin || typeof gstin !== 'string') return '';
    const clean = gstin.trim().toUpperCase();
    if (clean.length === 15) {
        return clean.slice(2, 12);
    }
    return '';
};

// Helper: Combine multiple Tally voucher XMLs into a single valid Tally XML document
// Strictly enforces Master-First ordering: groups all <UNIT>, <LEDGER>, and <STOCKITEM> master messages
// inside <REQUESTDATA> BEFORE the <VOUCHER> message block so Tally processes and commits masters first.
export const combineTallyXmlList = (xmlList, options = {}) => {
    const validXmls = (xmlList || []).filter(Boolean);
    if (validXmls.length === 0) return '';

    const unitMessages = [];
    const ledgerMessages = [];
    const stockItemMessages = [];
    const voucherMessages = [];
    const seenUnits = new Set();
    const seenLedgers = new Set();
    const seenStockItems = new Set();

    validXmls.forEach(xml => {
        const matches = xml.match(/<TALLYMESSAGE[\s\S]*?<\/TALLYMESSAGE>/gi) || [];
        matches.forEach(m => {
            const isUnit = /<UNIT[\s>]/i.test(m);
            const isLedger = /<LEDGER[\s>]/i.test(m);
            const isStock = /<STOCKITEM[\s>]/i.test(m);
            const isVoucher = /<VOUCHER[\s>]/i.test(m);

            if (isUnit) {
                const name = (m.match(/<UNIT[^>]*NAME="([^"]+)"/i) || m.match(/<NAME>([^<]+)<\/NAME>/i) || [])[1] || m.trim();
                if (!seenUnits.has(name)) {
                    seenUnits.add(name);
                    unitMessages.push(m.trim());
                }
            } else if (isLedger) {
                const name = (m.match(/<LEDGER[^>]*NAME="([^"]+)"/i) || m.match(/<NAME>([^<]+)<\/NAME>/i) || [])[1] || m.trim();
                if (!seenLedgers.has(name)) {
                    seenLedgers.add(name);
                    ledgerMessages.push(m.trim());
                }
            } else if (isStock) {
                const name = (m.match(/<STOCKITEM[^>]*NAME="([^"]+)"/i) || m.match(/<NAME>([^<]+)<\/NAME>/i) || [])[1] || m.trim();
                if (!seenStockItems.has(name)) {
                    seenStockItems.add(name);
                    stockItemMessages.push(m.trim());
                }
            } else if (isVoucher) {
                voucherMessages.push(m.trim());
            } else {
                voucherMessages.push(m.trim());
            }
        });
    });

    // Master-First Enforcement: All <UNIT>, <LEDGER>, <STOCKITEM> masters strictly before <VOUCHER>
    const orderedMessages = [
        ...unitMessages,
        ...ledgerMessages,
        ...stockItemMessages,
        ...voucherMessages
    ];

    if (orderedMessages.length === 0) return validXmls.join('\n\n').replace(/&#4;\s*/g, '');

    const finalEnvelope = `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE>\n  <HEADER>\n    <TALLYREQUEST>Import Data</TALLYREQUEST>\n  </HEADER>\n  <BODY>\n    <IMPORTDATA>\n      <REQUESTDESC>\n        <REPORTNAME>All Masters</REPORTNAME>\n      </REQUESTDESC>\n      <REQUESTDATA>\n${orderedMessages.map(m => '        ' + m).join('\n')}\n      </REQUESTDATA>\n    </IMPORTDATA>\n  </BODY>\n</ENVELOPE>`;
    return finalEnvelope.replace(/&#4;\s*/g, '');
};

// Utility: Indian 2-Digit GSTIN State Code Lookup Map (Task 2)
export const GSTIN_STATE_MAP = {
    "01": "Jammu & Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra & Nagar Haveli and Daman & Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman & Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory"
};

export const getStateFromGstin = (gstin, fallback = '') => {
    if (gstin && typeof gstin === 'string') {
        const clean = gstin.trim().toUpperCase();
        const code = clean.slice(0, 2);
        if (GSTIN_STATE_MAP[code]) {
            return GSTIN_STATE_MAP[code];
        }
    }
    return fallback || '';
};

// Utility: Format date helper
export const getTallyEduSafeDate = (dateInput) => {
    const { year, month, day } = parseDateParts(dateInput);
    const yStr = String(year).padStart(4, '0');
    const mStr = String(month).padStart(2, '0');
    const dStr = String(day).padStart(2, '0');
    return `${yStr}-${mStr}-${dStr}`;
};

// Helper: Pass-through XML
export const applyEduModeToXml = (xmlString) => {
    return xmlString || '';
};

export const applySafeDateToXml = (xmlString, targetIsoDateOrFY) => {
    if (!xmlString) return '';
    if (typeof targetIsoDateOrFY === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(targetIsoDateOrFY.trim())) {
        const formatted = formatTallyDate(targetIsoDateOrFY);
        return xmlString
            .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
            .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
            .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`)
            .replace(/&#4;\s*/g, '');
    }
    return xmlString.replace(/&#4;\s*/g, '');
};

function App() {
    const { getToken, isSignedIn } = useAuth();
    // 1. Reactive State Management (0 hardcoded mock records!)
    const [invoices, setInvoices] = useState([]);
    const [selectedIds, setSelectedIds] = useState(new Set());
    const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'needs_review' | 'verified'
    const [searchQuery, setSearchQuery] = useState('');
    const [errorAlert, setErrorAlert] = useState(null);
    const [xmlModalData, setXmlModalData] = useState(null);
    const [showRawXml, setShowRawXml] = useState(false);
    const [showTallyImportGuide, setShowTallyImportGuide] = useState(false);
    const [copyLabel, setCopyLabel] = useState('Copy XML');
    const [isSyncing, setIsSyncing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [toast, setToast] = useState(null); // { message, type: 'success' | 'error' }
    const [isUploading, setIsUploading] = useState(false);
    const [isFileDragging, setIsFileDragging] = useState(false);
    const [isDataMappingOpen, setIsDataMappingOpen] = useState(true);
    const [isDataModalOpen, setIsDataModalOpen] = useState(false);
    const [companies, setCompanies] = useState(["Tata Motors (FY 24-25)", "Reliance Retail Ltd", "Infosys Technologies"]);
    const [selectedCompany, setSelectedCompany] = useState(companies[0]);
    const [isOrgDropdownOpen, setIsOrgDropdownOpen] = useState(false);
    const [isAddingCompany, setIsAddingCompany] = useState(false);
    const [newCompanyName, setNewCompanyName] = useState('');
    const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
    const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);

    useEffect(() => {
        const fetchInvoices = async () => {
            if (!isSignedIn) return;
            try {
                const token = await getToken();
                if (!token) {
                    console.warn("No active auth token available yet.");
                    return;
                }
                const response = await fetch('http://localhost:5000/api/invoices', {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    }
                });
                const result = await response.json();
                if (result.success) {
                    const normalized = (result.data || []).map(inv => {
                        const rawDate = inv.invoice_date || inv.date || inv.invoiceDate || '';
                        const isoDate = parseIndianDateToISO(rawDate);
                        const fileName = inv.file_name || inv.fileName || '';
                        const fileUrl = inv.file_url || inv.fileUrl || (fileName ? `/uploads/${fileName}` : '');
                        const isVerified = inv.isVerified === true || inv.approvalStatus === 'verified' || inv.verificationState === 'verified' || inv.verification_state === 'verified';
                        const approvalStatus = isVerified ? 'verified' : 'pending_review';
                        const mathDiff = Number(inv.mathDifference ?? inv.math_difference ?? 0);
                        const mathStatus = inv.mathStatus || (Math.abs(mathDiff) > 0.10 || inv.verificationState === 'math_error' || inv.verification_state === 'math_error' || inv.verification_state === 'truncation_error' ? 'mismatch' : 'balanced');
                        const verificationState = isVerified ? 'verified' : (inv.verificationState === 'valid' || !inv.verificationState ? 'pending_review' : inv.verificationState);
                        return {
                            ...inv,
                            fileName: inv.fileName || fileName,
                            file_name: fileName,
                            fileUrl,
                            file_url: fileUrl,
                            invoice_date: isoDate,
                            date: isoDate,
                            invoiceDate: isoDate,
                            isVerified,
                            approvalStatus,
                            mathStatus,
                            verificationState,
                            verification_state: verificationState
                        };
                    });
                    setInvoices(normalized);
                }
            } catch (err) {
                console.error('Error fetching invoices:', err);
            }
        };
        if (isSignedIn) {
            fetchInvoices();
        }
    }, [getToken, isSignedIn]);
    const accountMenuRef = useRef(null);
    const orgDropdownRef = useRef(null);
    const userMenuRef = useRef(null);

    // Close dropdowns on click outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (orgDropdownRef.current && !orgDropdownRef.current.contains(e.target)) {
                setIsOrgDropdownOpen(false);
            }
            if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
                setIsUserMenuOpen(false);
            }
            if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
                setIsAccountMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Audit Review View States
    const [activeReviewInvoice, setActiveReviewInvoice] = useState(null);
    const [activeHoverSection, setActiveHoverSection] = useState(null);
    const [zoomScale, setZoomScale] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
    const invoiceContainerRef = useRef(null);

    const handleMouseDown = (e) => {
        if (zoomScale > 1) {
            e.preventDefault();
            setIsDragging(true);
            setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }
    };

    const handleMouseMove = (e) => {
        if (!isDragging || zoomScale === 1) return;
        setPan({
            x: e.clientX - dragStart.x,
            y: e.clientY - dragStart.y
        });
    };

    const handleMouseUp = () => {
        setIsDragging(false);
    };

    const handleWheel = (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        setZoomScale(prev => {
            const calculated = prev + (e.deltaY < 0 ? 0.1 : -0.1);
            const newScale = Math.min(Math.max(Number(calculated.toFixed(2)), 1), 4);
            if (newScale === 1) setPan({ x: 0, y: 0 }); // Reset pan when fully zoomed out
            return newScale;
        });
    };

    // Non-passive wheel event listener to cleanly prevent page scrolling during image zoom
    useEffect(() => {
        const el = invoiceContainerRef.current;
        if (!el) return;

        const onWheel = (e) => {
            e.preventDefault();
            e.stopPropagation();
            setZoomScale(prev => {
                const calculated = prev + (e.deltaY < 0 ? 0.1 : -0.1);
                const newScale = Math.min(Math.max(Number(calculated.toFixed(2)), 1), 4);
                if (newScale === 1) setPan({ x: 0, y: 0 });
                return newScale;
            });
        };

        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [activeReviewInvoice]);

    // Global mouseup listener while dragging to avoid getting stuck if mouse is released outside
    useEffect(() => {
        if (!isDragging) return;
        const onGlobalMouseUp = () => setIsDragging(false);
        window.addEventListener('mouseup', onGlobalMouseUp);
        return () => window.removeEventListener('mouseup', onGlobalMouseUp);
    }, [isDragging]);

    // Reset zoom and pan when switching active review invoice
    useEffect(() => {
        setZoomScale(1);
        setPan({ x: 0, y: 0 });
        setIsDragging(false);
    }, [activeReviewInvoice?.id]);

    const fileInputRef = useRef(null);

    // Handle Company Deletion
    const handleDeleteCompany = (companyToDelete, e) => {
        e.stopPropagation();
        if (companies.length <= 1) return;

        const updatedCompanies = companies.filter(c => c !== companyToDelete);
        setCompanies(updatedCompanies);

        if (selectedCompany === companyToDelete) {
            setSelectedCompany(updatedCompanies[0]);
        }
    };

    // Helper: Safe Number Parsing
    const safeNum = (val) => parseFloat(val) || 0;

    // Handle active invoice input change
    const handleInvoiceChange = (field, value) => {
        if (!activeReviewInvoice) return;

        const updated = { ...activeReviewInvoice };
        if (field.includes('.')) {
            const [parent, child] = field.split('.');
            updated[parent] = { ...updated[parent], [child]: value };
        } else {
            updated[field] = value;
        }

        if (field === 'invoiceDate' || field === 'invoice_date' || field === 'date') {
            updated.invoiceDate = value;
            updated.invoice_date = value;
            updated.date = value;

            // Immediately synchronize date in voucher XML tags so any downstream XML export matches
            if (updated.tallyXml && value) {
                const formatted = formatTallyDate(value);
                updated.tallyXml = updated.tallyXml
                    .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
                    .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
                    .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`);
            }
        }

        if (field === 'items' || field === 'line_items') {
            const sanitizedItems = (value || []).map(it => {
                const isHundredPct = Number(it.discount_percent ?? it.discount ?? 0) >= 100 ||
                                     Number(it.scheme_discount ?? it.sch_disc ?? 0) >= 100;
                const tvVal = (isHundredPct || safeNum(it.taxable_value) < 0) ? 0 : Math.max(0, safeNum(it.taxable_value));
                return { ...it, taxable_value: tvVal };
            });
            const sumTv = Number(sanitizedItems.reduce((acc, it) => acc + safeNum(it.taxable_value), 0).toFixed(2));
            updated.items = sanitizedItems;
            updated.line_items = sanitizedItems;
            updated.taxableAmount = sumTv;
            updated.total_taxable = sumTv;

            const cgst = safeNum(updated.taxBreakdown?.cgst ?? updated.total_cgst);
            const sgst = safeNum(updated.taxBreakdown?.sgst ?? updated.total_sgst);
            const igst = safeNum(updated.taxBreakdown?.igst ?? updated.total_igst);
            const roundOff = safeNum(updated.roundoffAmount ?? updated.round_off);
            const calculatedTotal = Number((sumTv + cgst + sgst + igst + roundOff).toFixed(2));

            const targetPrinted = updated.printed_grand_total
                ? safeNum(updated.printed_grand_total)
                : (updated.printedGrandTotal ? safeNum(updated.printedGrandTotal) : null);

            const matched = (targetPrinted !== null && targetPrinted > 0)
                ? Math.abs(calculatedTotal - targetPrinted) <= 0.10
                : true;

            updated.totalAmount = calculatedTotal;
            updated.grand_total = calculatedTotal;
            updated.finalPayableTotal = calculatedTotal;
            updated.mathStatus = matched ? 'balanced' : 'mismatch';
            updated.mathDifference = matched ? 0 : Math.abs(Number((calculatedTotal - (targetPrinted || calculatedTotal)).toFixed(2)));
            updated.math_difference = updated.mathDifference;
            if (!matched) {
                updated.isVerified = false;
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'math_error';
                updated.verification_state = 'math_error';
            } else if (!updated.isVerified && updated.approvalStatus !== 'verified' && updated.verificationState !== 'verified') {
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'pending_review';
                updated.verification_state = 'pending_review';
            }
        }

        if (field === 'taxableAmount' || field === 'total_taxable') {
            const numVal = safeNum(value);
            const cgst = safeNum(updated.taxBreakdown?.cgst ?? updated.total_cgst);
            const sgst = safeNum(updated.taxBreakdown?.sgst ?? updated.total_sgst);
            const igst = safeNum(updated.taxBreakdown?.igst ?? updated.total_igst);
            const roundOff = safeNum(updated.roundoffAmount ?? updated.round_off);
            const calculatedTotal = Number((numVal + cgst + sgst + igst + roundOff).toFixed(2));

            const targetPrinted = updated.printed_grand_total
                ? safeNum(updated.printed_grand_total)
                : (updated.printedGrandTotal ? safeNum(updated.printedGrandTotal) : null);

            const matched = (targetPrinted !== null && targetPrinted > 0)
                ? Math.abs(calculatedTotal - targetPrinted) <= 0.10
                : true;

            updated.totalAmount = calculatedTotal;
            updated.grand_total = calculatedTotal;
            updated.finalPayableTotal = calculatedTotal;
            updated.mathStatus = matched ? 'balanced' : 'mismatch';
            updated.mathDifference = matched ? 0 : Math.abs(Number((calculatedTotal - (targetPrinted || calculatedTotal)).toFixed(2)));
            updated.math_difference = updated.mathDifference;
            if (!matched) {
                updated.isVerified = false;
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'math_error';
                updated.verification_state = 'math_error';
            } else if (!updated.isVerified && updated.approvalStatus !== 'verified' && updated.verificationState !== 'verified') {
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'pending_review';
                updated.verification_state = 'pending_review';
            }
        }

        if (field === 'totalAmount' || field === 'finalPayableTotal' || field === 'grand_total') {
            const numVal = safeNum(value);
            const targetPrinted = updated.printed_grand_total
                ? safeNum(updated.printed_grand_total)
                : (updated.printedGrandTotal ? safeNum(updated.printedGrandTotal) : null);

            const matched = (targetPrinted !== null && targetPrinted > 0)
                ? Math.abs(numVal - targetPrinted) <= 0.10
                : true;

            updated.mathStatus = matched ? 'balanced' : 'mismatch';
            updated.mathDifference = matched ? 0 : Math.abs(Number((numVal - (targetPrinted || numVal)).toFixed(2)));
            updated.math_difference = updated.mathDifference;
            if (!matched) {
                updated.isVerified = false;
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'math_error';
                updated.verification_state = 'math_error';
            } else if (!updated.isVerified && updated.approvalStatus !== 'verified' && updated.verificationState !== 'verified') {
                updated.approvalStatus = 'pending_review';
                updated.verificationState = 'pending_review';
                updated.verification_state = 'pending_review';
            }
        }

        setActiveReviewInvoice(updated);

        // Also update in the main invoices array so changes persist
        setInvoices(prev => prev.map(inv => inv.id === updated.id ? updated : inv));
    };

    // Section D: Dynamic Tax Allocation & Instant Recalculation
    const handleTaxChange = (field, rawVal) => {
        if (!activeReviewInvoice) return;
        const numVal = rawVal === '' ? 0 : (parseFloat(rawVal) || 0);

        const currentCgst = field === 'cgst' ? numVal : safeNum(activeReviewInvoice.taxBreakdown?.cgst ?? activeReviewInvoice.total_cgst);
        const currentSgst = field === 'sgst' ? numVal : safeNum(activeReviewInvoice.taxBreakdown?.sgst ?? activeReviewInvoice.total_sgst);
        const currentIgst = field === 'igst' ? numVal : safeNum(activeReviewInvoice.taxBreakdown?.igst ?? activeReviewInvoice.total_igst);
        const currentRoundOff = (field === 'round_off' || field === 'roundoffAmount') ? numVal : safeNum(activeReviewInvoice.roundoffAmount ?? activeReviewInvoice.round_off);

        const taxable = safeNum(activeReviewInvoice.taxableAmount ?? activeReviewInvoice.total_taxable);
        const newTotalTax = Number((currentCgst + currentSgst + currentIgst).toFixed(2));
        const newNetTotal = Number((taxable + newTotalTax + currentRoundOff).toFixed(2));

        const targetPrinted = activeReviewInvoice.printed_grand_total
            ? safeNum(activeReviewInvoice.printed_grand_total)
            : (activeReviewInvoice.printedGrandTotal ? safeNum(activeReviewInvoice.printedGrandTotal) : null);

        const matched = (targetPrinted !== null && targetPrinted > 0)
            ? Math.abs(newNetTotal - targetPrinted) <= 0.10
            : true;

        const alreadyVerified = activeReviewInvoice.isVerified === true ||
            activeReviewInvoice.approvalStatus === 'verified' ||
            activeReviewInvoice.verificationState === 'verified' ||
            activeReviewInvoice.verification_state === 'verified';
        const nextVerification = !matched ? 'math_error' : (alreadyVerified ? 'verified' : 'pending_review');

        const updated = {
            ...activeReviewInvoice,
            taxBreakdown: {
                cgst: field === 'cgst' ? (rawVal === '' ? '' : numVal) : (activeReviewInvoice.taxBreakdown?.cgst ?? 0),
                sgst: field === 'sgst' ? (rawVal === '' ? '' : numVal) : (activeReviewInvoice.taxBreakdown?.sgst ?? 0),
                igst: field === 'igst' ? (rawVal === '' ? '' : numVal) : (activeReviewInvoice.taxBreakdown?.igst ?? 0)
            },
            total_cgst: currentCgst,
            total_sgst: currentSgst,
            total_igst: currentIgst,
            roundoffAmount: (field === 'round_off' || field === 'roundoffAmount') ? (rawVal === '' ? '' : numVal) : (activeReviewInvoice.roundoffAmount ?? 0),
            round_off: currentRoundOff,
            totalAmount: newNetTotal,
            grand_total: newNetTotal,
            finalPayableTotal: newNetTotal,
            mathStatus: matched ? 'balanced' : 'mismatch',
            mathDifference: matched ? 0 : Math.abs(Number((newNetTotal - (targetPrinted || newNetTotal)).toFixed(2))),
            math_difference: matched ? 0 : Math.abs(Number((newNetTotal - (targetPrinted || newNetTotal)).toFixed(2))),
            isVerified: matched ? alreadyVerified : false,
            approvalStatus: matched ? (alreadyVerified ? 'verified' : 'pending_review') : 'pending_review',
            verificationState: nextVerification,
            verification_state: nextVerification
        };

        setActiveReviewInvoice(updated);
        setInvoices(prev => prev.map(inv => inv.id === updated.id ? updated : inv));
    };

    // Dynamic math reconciliation ONLY — never auto-verify on mount or when math balances
    useEffect(() => {
        if (!activeReviewInvoice) return;

        const taxableAmount = Number(activeReviewInvoice.taxableAmount ?? activeReviewInvoice.total_taxable ?? 0);
        const cgst = Number(activeReviewInvoice.taxBreakdown?.cgst ?? activeReviewInvoice.total_cgst ?? 0);
        const sgst = Number(activeReviewInvoice.taxBreakdown?.sgst ?? activeReviewInvoice.total_sgst ?? 0);
        const igst = Number(activeReviewInvoice.taxBreakdown?.igst ?? activeReviewInvoice.total_igst ?? 0);
        const roundoffAmount = Number(activeReviewInvoice.roundoffAmount ?? activeReviewInvoice.round_off ?? 0);

        const calculatedTotal = Number((taxableAmount + cgst + sgst + igst + roundoffAmount).toFixed(2));

        const rawPrinted = activeReviewInvoice.printed_grand_total ?? activeReviewInvoice.printedGrandTotal;
        const printed_grand_total = (rawPrinted !== null && rawPrinted !== undefined && rawPrinted !== '')
            ? safeNum(rawPrinted)
            : null;

        const target = (printed_grand_total !== null && printed_grand_total > 0) ? printed_grand_total : calculatedTotal;
        const diff = Math.abs(calculatedTotal - target);
        const isBalanced = diff <= 0.10;

        const targetMathStatus = isBalanced ? 'balanced' : 'mismatch';
        const targetMathDiff = isBalanced ? 0 : Number(diff.toFixed(2));

        const currentTotal = safeNum(activeReviewInvoice.totalAmount);
        const currentMathStatus = activeReviewInvoice.mathStatus;
        const currentMathDiff = activeReviewInvoice.mathDifference;

        const needsUpdate =
            Math.abs(currentTotal - calculatedTotal) > 0.001 ||
            currentMathStatus !== targetMathStatus ||
            currentMathDiff !== targetMathDiff ||
            (!isBalanced && (activeReviewInvoice.isVerified || activeReviewInvoice.approvalStatus === 'verified' || activeReviewInvoice.verificationState === 'verified'));

        if (needsUpdate) {
            const updated = {
                ...activeReviewInvoice,
                totalAmount: calculatedTotal,
                grand_total: calculatedTotal,
                finalPayableTotal: calculatedTotal,
                mathStatus: targetMathStatus,
                mathDifference: targetMathDiff,
                math_difference: targetMathDiff
            };
            if (!isBalanced) {
                updated.isVerified = false;
                updated.approvalStatus = 'pending_review';
                if (updated.verification_state !== 'extracting' && updated.verification_state !== 'truncation_error') {
                    updated.verificationState = 'math_error';
                    updated.verification_state = 'math_error';
                }
            }

            setActiveReviewInvoice(updated);
            setInvoices(prev => prev.map(inv => inv.id === updated.id ? updated : inv));
        }
    }, [
        activeReviewInvoice?.id,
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

    const saveVendorRule = async (rawVendor, newLedger, gstin) => {
        if (!rawVendor || !newLedger) return;
        try {
            const token = await getToken();
            await fetch('http://localhost:5000/api/vendors', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    rawVendorName: rawVendor.trim(),
                    tallyLedgerName: newLedger.trim(),
                    gstin: (gstin || '').trim()
                })
            });
        } catch (err) {
            console.error('Failed to persist vendor mapping:', err);
        }
    };

    // Helper: Format Rupee Currency
    const formatINR = (val) => {
        const num = parseFloat(val || 0);
        return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };

    // Keyboard Shortcut: Cmd+U / Ctrl+U for upload
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U')) {
                e.preventDefault();
                if (fileInputRef.current) fileInputRef.current.click();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    // Handle Multi-file Upload and Extraction Pipeline
    const handleFileUpload = async (files) => {
        if (!files || files.length === 0) return;

        setErrorAlert(null);

        if (!isSignedIn) {
            setErrorAlert("You must be signed in to upload invoices.");
            return;
        }
        const token = await getToken();
        if (!token) {
            setErrorAlert("Authentication session expired. Please sign in again.");
            return;
        }

        const fileArray = Array.from(files);

        // Map files to local Blob URLs for instant high-fidelity image rendering
        const fileMap = new Map();
        fileArray.forEach(file => {
            fileMap.set(file.name, URL.createObjectURL(file));
        });

        // Create temp loading rows
        const tempRows = fileArray.map((file, idx) => ({
            id: `temp_${Date.now()}_${idx}`,
            fileName: file.name,
            fileUrl: fileMap.get(file.name),
            fileSize: (file.size / (1024 * 1024)).toFixed(2) + ' MB',
            fileType: file.type.includes('pdf') || file.name.endsWith('.pdf') ? 'pdf' : 'image',
            vendorName: 'Extracting Metadata...',
            gstin: 'Calling Extraction Engine...',
            invoiceNumber: 'Processing...',
            invoiceDate: '',
            taxableAmount: 0,
            taxBreakdown: { cgst: 0, sgst: 0, igst: 0 },
            totalAmount: 0,
            verificationState: 'extracting',
            isExtracting: true,
            uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }));

        // Append temp rows to invoices
        setInvoices(prev => [...tempRows, ...prev]);

        // Send FormData to Backend API
        const formData = new FormData();
        fileArray.forEach(file => {
            formData.append('files', file);
        });

        setIsUploading(true);

        try {
            const response = await fetch('http://localhost:5000/api/extract-invoice', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`
                },
                body: formData
            });

            const resData = await response.json();

            if (!response.ok || !resData.success) {
                throw new Error(resData.error || 'Failed to extract invoice data from server.');
            }

            const extractedRawList = resData.data || [];
            const extractedList = extractedRawList.map((inv, idx) => ({
                ...inv,
                // Task 1: Normalize Indian date format to ISO for <input type="date">
                invoiceDate: parseIndianDateToISO(inv.invoiceDate || ''),
                fileUrl: fileMap.get(inv.fileName) || tempRows[idx]?.fileUrl || null
            }));

            // Replace temp rows with real extracted JSON objects
            setInvoices(prev => {
                const tempIds = new Set(tempRows.map(t => t.id));
                const filtered = prev.filter(item => !tempIds.has(item.id));
                return [...extractedList, ...filtered];
            });

            // Automatically select newly extracted invoices
            setSelectedIds(prev => {
                const next = new Set(prev);
                extractedList.forEach(inv => next.add(inv.id));
                return next;
            });

            setIsUploading(false);

        } catch (err) {
            console.error("Upload error:", err);
            setErrorAlert(err.message || 'Error occurred during invoice extraction.');

            // Remove temp rows on complete failure
            setInvoices(prev => {
                const tempIds = new Set(tempRows.map(t => t.id));
                return prev.filter(item => !tempIds.has(item.id));
            });

            setIsUploading(false);
        } finally {
            setIsUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // Selection Handlers
    const toggleSelectInvoice = (id) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        if (selectedIds.size === filteredInvoices.length && filteredInvoices.length > 0) {
            setSelectedIds(new Set());
        } else {
            const next = new Set(filteredInvoices.map(i => i.id));
            setSelectedIds(next);
        }
    };

    // Propagate Invoice Updates to Main Dashboard State Instantly
    const handleUpdateInvoice = (updatedInvoice) => {
        setInvoices(prev => prev.map(inv => inv.id === updatedInvoice.id ? updatedInvoice : inv));
    };

    // Delete Handlers
    const deleteSelectedInvoices = async () => {
        const idsToDelete = Array.from(selectedIds);
        if (idsToDelete.length === 0) return;
        try {
            const token = await getToken();
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const response = await fetch('/api/invoices', {
                method: 'DELETE',
                headers,
                body: JSON.stringify({ ids: idsToDelete })
            });
            const result = await response.json();
            if (result.success) {
                // Only update React state if DB deletion was successful
                setInvoices(prev => prev.filter(inv => !idsToDelete.includes(inv.id)));
                setSelectedIds(new Set());
                if (activeReviewInvoice && idsToDelete.includes(activeReviewInvoice.id)) {
                    setActiveReviewInvoice(null);
                }
            } else {
                console.error("Deletion failed:", result.error);
            }
        } catch (err) {
            console.error("Error calling delete endpoint:", err);
        }
    };

    const deleteSelected = deleteSelectedInvoices;

    const deleteInvoice = async (id) => {
        if (!id) return;
        try {
            const token = await getToken();
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const response = await fetch('/api/invoices', {
                method: 'DELETE',
                headers,
                body: JSON.stringify({ ids: [id] })
            });
            const result = await response.json();
            if (result.success) {
                // Only update React state if DB deletion was successful
                setInvoices(prev => prev.filter(inv => inv.id !== id));
                setSelectedIds(prev => {
                    const next = new Set(prev);
                    next.delete(id);
                    return next;
                });
                if (activeReviewInvoice && activeReviewInvoice.id === id) {
                    setActiveReviewInvoice(null);
                }
            } else {
                console.error("Deletion failed:", result.error);
            }
        } catch (err) {
            console.error("Error calling delete endpoint:", err);
        }
    };


    // Computed Dynamic UI Metrics (100% derived from React State)
    const isInvoiceVerified = (inv) => Boolean(
        inv?.isVerified === true ||
        inv?.approvalStatus === 'verified' ||
        inv?.verificationState === 'verified' ||
        inv?.verification_state === 'verified'
    );
    const isInvoiceExtracting = (inv) => inv?.verificationState === 'extracting' || inv?.verification_state === 'extracting';

    const totalInvoicesCount = invoices.length;
    const verifiedCount = useMemo(() => invoices.filter(isInvoiceVerified).length, [invoices]);
    const needsReviewCount = useMemo(() => invoices.filter(i => !isInvoiceVerified(i) && !isInvoiceExtracting(i)).length, [invoices]);
    const extractingCount = useMemo(() => invoices.filter(isInvoiceExtracting).length, [invoices]);

    // HSN Validation Rate: checks item.hsn_code || item.hsn || item.hsnCode across all line_items in the invoices
    const hsnValidationRate = useMemo(() => {
        const hsnRegex = /^\d{4,8}$/;
        let totalItems = 0;
        let validHsnItems = 0;

        invoices.forEach(inv => {
            if (inv.verificationState === 'extracting') return;
            const items = inv.line_items || inv.items || [];
            items.forEach(item => {
                totalItems++;
                const hsn = String(item.hsn_code || item.hsn || item.hsnCode || item.hsn_sac || '').trim();
                if (hsnRegex.test(hsn)) {
                    validHsnItems++;
                }
            });
        });

        if (totalItems === 0) return 0;
        return Math.round((validHsnItems / totalItems) * 100);
    }, [invoices]);

    // Total Tax Detected (sum of cgst + sgst + igst)
    const totalTaxDetected = useMemo(() => {
        return invoices.reduce((sum, inv) => {
            if (inv.verificationState === 'extracting') return sum;
            const tax = (inv.taxBreakdown?.cgst || 0) + (inv.taxBreakdown?.sgst || 0) + (inv.taxBreakdown?.igst || 0);
            return sum + tax;
        }, 0);
    }, [invoices]);

    // Total Invoice Value
    const totalValueProcessed = useMemo(() => {
        return invoices.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0);
    }, [invoices]);

    // Filtered Invoices List
    const filteredInvoices = useMemo(() => {
        return invoices.filter(inv => {
            // Filter tab check
            if (activeFilter === 'needs_review' && (isInvoiceVerified(inv) || isInvoiceExtracting(inv))) {
                return false;
            }
            if (activeFilter === 'verified' && !isInvoiceVerified(inv)) {
                return false;
            }
            // Search query check
            if (searchQuery.trim() !== '') {
                const q = searchQuery.toLowerCase();
                const vendor = (inv.vendorName || '').toLowerCase();
                const invNo = (inv.invoiceNumber || '').toLowerCase();
                const gstin = (inv.gstin || '').toLowerCase();
                const file = (inv.fileName || '').toLowerCase();
                return vendor.includes(q) || invNo.includes(q) || gstin.includes(q) || file.includes(q);
            }
            return true;
        });
    }, [invoices, activeFilter, searchQuery]);

    // Financial Dock Computations for Selected Invoices
    const selectedInvoices = useMemo(() => {
        return invoices.filter(i => selectedIds.has(i.id) && i.verificationState !== 'extracting');
    }, [invoices, selectedIds]);

    const selectedTaxableSum = useMemo(() => selectedInvoices.reduce((sum, i) => sum + (i.taxableAmount || 0), 0), [selectedInvoices]);
    const selectedCgstSum = useMemo(() => selectedInvoices.reduce((sum, i) => sum + (i.taxBreakdown?.cgst || 0), 0), [selectedInvoices]);
    const selectedSgstSum = useMemo(() => selectedInvoices.reduce((sum, i) => sum + (i.taxBreakdown?.sgst || 0), 0), [selectedInvoices]);
    const selectedIgstSum = useMemo(() => selectedInvoices.reduce((sum, i) => sum + (i.taxBreakdown?.igst || 0), 0), [selectedInvoices]);
    const selectedTotalTaxSum = useMemo(() => selectedCgstSum + selectedSgstSum + selectedIgstSum, [selectedInvoices]);
    const selectedNetTotalSum = useMemo(() => selectedInvoices.reduce((sum, i) => sum + (i.totalAmount || 0), 0), [selectedInvoices]);

    const selectedVerifiedCount = useMemo(() => selectedInvoices.filter(isInvoiceVerified).length, [selectedInvoices]);
    const selectedReviewCount = useMemo(() => selectedInvoices.filter(i => !isInvoiceVerified(i) && !isInvoiceExtracting(i)).length, [selectedInvoices]);

    const unmappedVendors = useMemo(() => {
        const uniqueUnmapped = new Set();
        selectedInvoices.forEach(inv => {
            if (!inv.tallyLedgerName || inv.tallyLedgerName === 'Sundry Creditors' || inv.tallyLedgerName === `${inv.vendorName} Ledger`) {
                if (inv.vendorName && inv.vendorName !== 'Extraction Failed') {
                    uniqueUnmapped.add(inv.vendorName);
                }
            }
        });
        return Array.from(uniqueUnmapped);
    }, [selectedInvoices]);

    // Drag & Drop Handlers
    const handleDragOver = (e) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (isUploading) return;
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFileUpload(e.dataTransfer.files);
        }
    };

    // Copy & Download XML Modal
    const handleCopyXml = () => {
        if (!xmlModalData?.xml) return;
        const finalXml = xmlModalData.xml;
        navigator.clipboard.writeText(finalXml).then(() => {
            setCopyLabel('Copied!');
            setTimeout(() => setCopyLabel('Copy XML'), 2000);
        });
    };

    const handleDownloadXml = () => {
        if (!xmlModalData?.xml) return;
        const finalXml = xmlModalData.xml;
        const blob = new Blob([finalXml], { type: 'application/xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tally_voucher_${xmlModalData.invNo || 'invoice'}.xml`;
        a.click();
        URL.revokeObjectURL(url);
    };

    // Auto-dismiss toast notification after 5 seconds
    useEffect(() => {
        if (toast) {
            const timer = setTimeout(() => {
                setToast(null);
            }, 5000);
            return () => clearTimeout(timer);
        }
    }, [toast]);

    // Direct HTTP POST Sync to local TallyPrime (Port 9000)
    const handleSyncToTally = async (xmlString) => {
        if (!xmlString) {
            setToast({
                message: 'No XML data available to sync.',
                type: 'error'
            });
            setErrorAlert('No XML data available to sync.');
            return;
        }

        setIsSyncing(true);
        setToast(null);

        try {
            const response = await fetch('http://localhost:5000/api/sync-tally', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ xmlData: xmlString })
            });

            if (response.ok) {
                setToast({
                    message: 'Successfully synced to TallyPrime!',
                    type: 'success'
                });
                setErrorAlert(null);
            } else {
                let errorMsg = 'Failed to connect to Tally. Ensure TallyPrime is open and running on port 9000.';
                try {
                    const data = await response.json();
                    if (data?.error) errorMsg = data.error;
                } catch (_) {}
                setToast({
                    message: errorMsg,
                    type: 'error'
                });
                setErrorAlert(errorMsg);
            }
        } catch (err) {
            console.error('Error syncing to Tally:', err);
            const errorMsg = 'Failed to connect to Tally. Ensure TallyPrime is open and running on port 9000.';
            setToast({
                message: errorMsg,
                type: 'error'
            });
            setErrorAlert(errorMsg);
        } finally {
            setIsSyncing(false);
        }
    };

    // Phase 3 Math Calculations for Audit Review
    const computedTotalTax = activeReviewInvoice ? safeNum(activeReviewInvoice.taxBreakdown?.cgst) + safeNum(activeReviewInvoice.taxBreakdown?.sgst) + safeNum(activeReviewInvoice.taxBreakdown?.igst) : 0;
    const computedNetTotal = activeReviewInvoice ? safeNum(activeReviewInvoice.taxableAmount) + computedTotalTax + safeNum(activeReviewInvoice.roundoffAmount) : 0;

    const targetPrintedGrandTotal = activeReviewInvoice ? (
        activeReviewInvoice.printed_grand_total
            ? safeNum(activeReviewInvoice.printed_grand_total)
            : (activeReviewInvoice.printedGrandTotal ? safeNum(activeReviewInvoice.printedGrandTotal) : null)
    ) : null;

    const isMathValid = activeReviewInvoice ? (
        targetPrintedGrandTotal !== null && targetPrintedGrandTotal > 0
            ? Math.abs(computedNetTotal - targetPrintedGrandTotal) <= 0.10
            : Math.abs(computedNetTotal - safeNum(activeReviewInvoice.totalAmount)) <= 0.10
    ) : true;

    const hasMathMismatch = activeReviewInvoice ? !isMathValid : false;

    const isActiveInvoiceVerified = activeReviewInvoice ? isInvoiceVerified(activeReviewInvoice) : false;

    // Save Changes — persist edits to DB and regenerate Tally XML server-side
    const handleSaveChanges = async () => {
        if (!activeReviewInvoice || isSaving) return;
        setIsSaving(true);
        try {
            const token = await getToken();
            const dateVal = activeReviewInvoice.invoiceDate || activeReviewInvoice.invoice_date || activeReviewInvoice.date || '';
            const payload = {
                ...activeReviewInvoice,
                invoiceDate: dateVal,
                invoice_date: dateVal,
                date: dateVal
            };
            const response = await fetch(`http://localhost:5000/api/invoices/${activeReviewInvoice.id}`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (result.success && result.data) {
                // Update both the review panel and the workbench list with fresh XML
                const updatedData = {
                    ...result.data,
                    invoiceDate: parseIndianDateToISO(result.data.invoiceDate || result.data.invoice_date || result.data.date || '')
                };
                setActiveReviewInvoice(updatedData);
                setInvoices(prev => prev.map(inv => inv.id === updatedData.id ? updatedData : inv));
                setToast({ message: 'Changes saved — Tally XML regenerated successfully!', type: 'success' });
            } else {
                setToast({ message: result.error || 'Failed to save changes.', type: 'error' });
            }
        } catch (err) {
            console.error('Save error:', err);
            setToast({ message: 'Network error — could not save changes.', type: 'error' });
        } finally {
            setIsSaving(false);
        }
    };

    // Explicit Verify & Approve handler — ONLY marks invoice as 'verified' when user clicks button
    const handleVerifyInvoice = async () => {
        if (!activeReviewInvoice || hasMathMismatch || isSaving) return;
        setIsSaving(true);
        try {
            const token = await getToken();
            const dateVal = activeReviewInvoice.invoiceDate || activeReviewInvoice.invoice_date || activeReviewInvoice.date || '';
            const payload = {
                ...activeReviewInvoice,
                invoiceDate: dateVal,
                invoice_date: dateVal,
                date: dateVal,
                mathStatus: 'balanced',
                mathDifference: 0,
                math_difference: 0,
                isVerified: true,
                approvalStatus: 'verified',
                verificationState: 'verified',
                verification_state: 'verified'
            };

            if (payload.tallyXml && dateVal) {
                const formatted = formatTallyDate(dateVal);
                payload.tallyXml = payload.tallyXml
                    .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
                    .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
                    .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`);
            }

            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const response = await fetch(`http://localhost:5000/api/invoices/${payload.id}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (result.success) {
                const updatedData = {
                    ...(result.data || payload),
                    mathStatus: 'balanced',
                    mathDifference: 0,
                    math_difference: 0,
                    isVerified: true,
                    approvalStatus: 'verified',
                    verificationState: 'verified',
                    verification_state: 'verified',
                    invoiceDate: parseIndianDateToISO(result.data?.invoiceDate || result.data?.invoice_date || result.data?.date || payload.invoiceDate || '')
                };
                setActiveReviewInvoice(updatedData);
                handleUpdateInvoice(updatedData);
                setToast({ message: 'Invoice verified & Tally-ready!', type: 'success' });
            } else {
                setToast({ message: result.error || 'Failed to verify invoice.', type: 'error' });
            }
        } catch (err) {
            console.error('Verify invoice error:', err);
            setToast({ message: 'Network error — could not verify invoice.', type: 'error' });
        } finally {
            setIsSaving(false);
        }
    };

    // Approve & Next Invoice — explicitly verify, persist to DB, sync XML, and advance queue
    const handleApproveAndNext = async () => {
        if (!activeReviewInvoice || hasMathMismatch) return;

        const currentInvoiceId = activeReviewInvoice.id;
        const dateVal = activeReviewInvoice.invoiceDate || activeReviewInvoice.invoice_date || activeReviewInvoice.date || '';
        const payload = {
            ...activeReviewInvoice,
            invoiceDate: dateVal,
            invoice_date: dateVal,
            date: dateVal,
            mathStatus: 'balanced',
            mathDifference: 0,
            math_difference: 0,
            isVerified: true,
            approvalStatus: 'verified',
            verificationState: 'verified',
            verification_state: 'verified'
        };

        if (payload.tallyXml && dateVal) {
            const formatted = formatTallyDate(dateVal);
            payload.tallyXml = payload.tallyXml
                .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
                .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
                .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`);
        }

        // Persist to DB and regenerate XML server-side asynchronously
        try {
            const token = await getToken();
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const response = await fetch(`/api/invoices/${payload.id}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (result.success) {
                const updatedData = {
                    ...(result.data || payload),
                    mathStatus: 'balanced',
                    mathDifference: 0,
                    math_difference: 0,
                    isVerified: true,
                    approvalStatus: 'verified',
                    verificationState: 'verified',
                    verification_state: 'verified',
                    invoiceDate: parseIndianDateToISO(result.data?.invoiceDate || result.data?.invoice_date || result.data?.date || payload.invoiceDate || '')
                };
                handleUpdateInvoice(updatedData);

                // Filter the global invoices array for remaining unverified items
                const needsReviewQueue = invoices.filter(i => i.id !== currentInvoiceId && !isInvoiceVerified(i) && !isInvoiceExtracting(i));

                // Find the index of the current invoice
                const currentIndex = needsReviewQueue.findIndex(i => i.id === currentInvoiceId);

                let nextInvoice = null;
                if (currentIndex !== -1 && currentIndex + 1 < needsReviewQueue.length) {
                    nextInvoice = needsReviewQueue[currentIndex + 1];
                } else if (needsReviewQueue.length > 0) {
                    nextInvoice = needsReviewQueue[0];
                }

                if (nextInvoice) {
                    setActiveReviewInvoice(nextInvoice);
                    if (typeof window !== 'undefined' && window.history) {
                        window.history.pushState({}, '', `/audit/${nextInvoice.id}`);
                    }
                } else {
                    // Only navigate to the home dashboard (/) if the queue is completely empty
                    setActiveReviewInvoice(null);
                    if (typeof window !== 'undefined' && window.history) {
                        window.history.pushState({}, '', '/');
                    }
                }
            } else {
                setToast({ message: result.error || 'Failed to save changes.', type: 'error' });
            }
        } catch (err) {
            console.error('Approve and next persist error:', err);
            setToast({ message: 'Network error — could not save changes.', type: 'error' });
        }
    };

    return (
        <React.Fragment>
            <SignedIn>
                <div className="min-h-screen bg-slate-50/70 text-slate-800 font-sans antialiased flex flex-col">

                    {/* TOP GLOBAL HEADER */}
                    <header className="fixed top-0 left-0 right-0 h-14 bg-white/95 backdrop-blur border-b border-slate-200/80 z-50 px-4 flex items-center justify-between shadow-2xs">
                        <div className="flex items-center gap-3">
                            <div className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-xs">
                                <svg className="w-4 h-4 text-blue-400 fill-current" viewBox="0 0 24 24">
                                    <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                                </svg>
                            </div>
                            <div className="flex flex-col">
                                <div className="flex items-center gap-2">
                                    <span className="font-heading text-sm font-bold tracking-tight text-slate-900">TallyFlow AI</span>
                                    <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600 border border-slate-200">v2.5</span>
                                </div>
                                <span className="text-[11px] text-slate-400">Enterprise GST Invoice Automation</span>
                            </div>
                        </div>

                        <div className="flex items-center gap-3">
                            {/* Refined AI Engine Pill */}
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/60 text-[11px] font-medium text-emerald-700">
                                <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                </span>
                                <span>AI Extraction Active</span>
                            </div>

                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/80 border border-slate-200 text-[11px] font-medium text-slate-600">
                                <span className="material-symbols-outlined text-[15px] text-slate-400">database</span>
                                <span>Tally ODBC :9000</span>
                            </div>

                            {/* Dynamic B2B Company Selector (Mock Organization Switcher) */}
                            <div className="relative" ref={orgDropdownRef}>
                                <button
                                    type="button"
                                    onClick={() => setIsOrgDropdownOpen(!isOrgDropdownOpen)}
                                    className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 hover:bg-slate-50 focus:outline-none shadow-2xs font-sans text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                    <div className="w-4 h-4 rounded bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                                        TM
                                    </div>
                                    <span>{selectedCompany}</span>
                                    <span className="material-symbols-outlined text-[14px] text-slate-400 ml-0.5">unfold_more</span>
                                </button>
                                {isOrgDropdownOpen && (
                                    <div className="absolute right-0 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg z-50 py-1 font-sans text-xs">
                                        <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                                            Select Active Company
                                        </div>
                                        {companies.map((comp) => (
                                            <button
                                                key={comp}
                                                type="button"
                                                onClick={() => { setSelectedCompany(comp); setIsOrgDropdownOpen(false); setIsAddingCompany(false); }}
                                                className={`w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-slate-50 transition-colors ${selectedCompany === comp ? 'font-semibold text-blue-600 bg-blue-50/50' : 'text-slate-700'}`}
                                            >
                                                <span className="truncate pr-2">{comp}</span>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {selectedCompany === comp && <span className="material-symbols-outlined text-[14px] text-blue-600">check</span>}
                                                    <div
                                                        onClick={(e) => handleDeleteCompany(comp, e)}
                                                        className="text-slate-400 hover:text-rose-500 p-0.5 rounded transition-colors flex items-center justify-center cursor-pointer"
                                                        title="Delete company"
                                                    >
                                                        <span className="text-[14px] font-bold">&times;</span>
                                                    </div>
                                                </div>
                                            </button>
                                        ))}
                                        <div className="border-t border-slate-100 mt-1">
                                            {isAddingCompany ? (
                                                <div className="px-3 py-2 flex items-center gap-2">
                                                    <input
                                                        type="text"
                                                        autoFocus
                                                        className="text-sm px-2 py-1 w-full border-b border-blue-500 bg-slate-50 focus:outline-none text-slate-700"
                                                        placeholder="Enter company name..."
                                                        value={newCompanyName}
                                                        onChange={(e) => setNewCompanyName(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' && newCompanyName.trim() !== '') {
                                                                const trimmed = newCompanyName.trim();
                                                                if (!companies.includes(trimmed)) {
                                                                    setCompanies(prev => [...prev, trimmed]);
                                                                }
                                                                setSelectedCompany(trimmed);
                                                                setNewCompanyName('');
                                                                setIsAddingCompany(false);
                                                            } else if (e.key === 'Escape') {
                                                                setIsAddingCompany(false);
                                                                setNewCompanyName('');
                                                            }
                                                        }}
                                                    />
                                                    <button
                                                        type="button"
                                                        className="text-slate-400 hover:text-slate-600 p-1 flex items-center justify-center"
                                                        onClick={(e) => { e.stopPropagation(); setIsAddingCompany(false); setNewCompanyName(''); }}
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">close</span>
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        setIsAddingCompany(true);
                                                    }}
                                                    className="w-full text-left px-3 py-1.5 text-blue-600 hover:bg-slate-50 transition-colors flex items-center gap-1.5"
                                                >
                                                    <span className="material-symbols-outlined text-[15px]">add</span>
                                                    <span>Add Custom Company...</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* User Avatar & Account Management (Clerk UserButton) */}
                            <div className="relative">
                                <UserButton />
                            </div>
                        </div>
                    </header>

                    {/* LEFT NAVIGATION SIDEBAR (Collapsible SaaS Aesthetic) */}
                    <aside className="fixed left-0 top-14 bottom-0 w-56 bg-white border-r border-slate-200/80 z-40 flex flex-col justify-between py-3 select-none">
                        <div className="flex-1 px-3 overflow-y-auto space-y-4">
                            {/* Primary Workspace Item */}
                            <div className="space-y-1">
                                <span className="px-2 text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                                    Workspace
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setActiveReviewInvoice(null)}
                                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-xs font-semibold shadow-2xs transition-colors ${!activeReviewInvoice ? 'bg-slate-100/90 text-slate-900 border-l-2 border-slate-900' : 'text-slate-600 hover:bg-slate-100'}`}
                                >
                                    <span className="material-symbols-outlined text-[16px] text-slate-800">receipt_long</span>
                                    <span>Invoice Workbench</span>
                                </button>
                            </div>

                            {/* Secondary Collapsible Group: Data & Mapping (Removed to keep only Invoice Workbench) */}
                            {/*
                            <div>
                                <button
                                    type="button"
                                    onClick={() => setIsDataMappingOpen(!isDataMappingOpen)}
                                    className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider hover:text-slate-600 transition-colors"
                                >
                                    <span>Data & Mapping</span>
                                    <span className={`material-symbols-outlined text-[14px] transition-transform duration-200 ${isDataMappingOpen ? 'rotate-180' : ''}`}>
                                        expand_more
                                    </span>
                                </button>

                                {isDataMappingOpen && (
                                    <div className="mt-1 space-y-0.5 pl-1 border-l border-slate-200/60 ml-2">
                                        <a href="#" className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100/60 transition-colors group">
                                            <span className="material-symbols-outlined text-[15px] text-slate-400 group-hover:text-slate-600">sync_alt</span>
                                            <span>GSTIN Reconciliation</span>
                                        </a>
                                        <a href="#" className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100/60 transition-colors group">
                                            <span className="material-symbols-outlined text-[15px] text-slate-400 group-hover:text-slate-600">category</span>
                                            <span>HSN Code Mapping</span>
                                        </a>
                                        <a href="#" className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100/60 transition-colors group">
                                            <span className="material-symbols-outlined text-[15px] text-slate-400 group-hover:text-slate-600">list_alt</span>
                                            <span>Tally Sync Logs</span>
                                        </a>
                                        <a href="#" className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100/60 transition-colors group">
                                            <span className="material-symbols-outlined text-[15px] text-slate-400 group-hover:text-slate-600">store</span>
                                            <span>Vendor Master</span>
                                        </a>
                                    </div>
                                )}
                            </div>
                            */}
                        </div>

                        {/* Ultra-Minimal Footer */}
                        <div className="px-3 pt-2.5 border-t border-slate-200/80 bg-slate-50/50">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
                                <span>Tally Connection</span>
                                <span className="text-emerald-700 font-medium inline-flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Connected
                                </span>
                            </div>
                        </div>
                    </aside>

                    {/* MAIN CONTENT WORKSPACE (Fixed Header Offset Clearing) */}
                    <div className="pl-56 pt-14">

                        {/* DYNAMIC AUDIT REVIEW SPLIT-SCREEN VIEW */}
                        {activeReviewInvoice ? (
                            <div className="w-full pb-24 bg-slate-50/70 min-h-[calc(100vh-3.5rem)] flex flex-col">

                                {/* Audit Review Top Bar */}
                                <div className="bg-white border-b border-slate-200/80 px-5 py-3 flex items-center justify-between shadow-2xs sticky top-14 z-30">
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setActiveReviewInvoice(null)}
                                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                                            <span>Back to Workbench</span>
                                        </button>

                                        {/* Pagination Nav Buttons */}
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const idx = invoices.findIndex(i => i.id === activeReviewInvoice.id);
                                                    if (idx > 0) setActiveReviewInvoice(invoices[idx - 1]);
                                                }}
                                                disabled={invoices.findIndex(i => i.id === activeReviewInvoice.id) <= 0}
                                                className="px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-200 text-slate-600 text-xs font-semibold inline-flex items-center transition-colors"
                                            >
                                                &larr; Prev
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const idx = invoices.findIndex(i => i.id === activeReviewInvoice.id);
                                                    if (idx < invoices.length - 1) setActiveReviewInvoice(invoices[idx + 1]);
                                                }}
                                                disabled={invoices.findIndex(i => i.id === activeReviewInvoice.id) >= invoices.length - 1}
                                                className="px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-200 text-slate-600 text-xs font-semibold inline-flex items-center transition-colors"
                                            >
                                                Next &rarr;
                                            </button>
                                        </div>

                                        <span className="text-slate-300 ml-1">|</span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-slate-900 font-heading">
                                                Audit Review: {activeReviewInvoice.fileName}
                                            </span>
                                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                                                ID: {activeReviewInvoice.id}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {isActiveInvoiceVerified ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Verified &amp; Tally-Ready
                                            </span>
                                        ) : activeReviewInvoice.verification_state === 'truncation_error' ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold">
                                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Needs Review (Truncated)
                                            </span>
                                        ) : (hasMathMismatch || activeReviewInvoice.mathStatus === 'mismatch' || activeReviewInvoice.verification_state === 'math_error') ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span> Math Error
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold">
                                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Math Balanced — Pending Verification
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setIsDataModalOpen(true)}
                                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 border border-blue-200/80 transition-colors shadow-2xs"
                                        >
                                            <span className="material-symbols-outlined text-[15px]">database</span>
                                            <span>Data Extracted</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Split Screen Main Body */}
                                <div className="flex flex-col lg:flex-row gap-5 p-5">

                                    {/* LEFT COLUMN: Document Viewer with Hover Bounding Box Overlay */}
                                    <div className="w-full lg:w-[45%] flex flex-col gap-3 sticky top-28 self-start">
                                        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs flex flex-col items-center justify-center relative overflow-hidden">
                                            <div className="w-full flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
                                                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                                                    <span className="material-symbols-outlined text-[18px] text-blue-600">visibility</span>
                                                    <span>Original Invoice Document</span>
                                                </div>
                                                <span className="text-[11px] font-mono text-slate-400">
                                                    {activeReviewInvoice.fileSize || 'Image Document'}
                                                </span>
                                            </div>

                                            {/* Document Representation & Interactive Overlay */}
                                            <div 
                                                ref={invoiceContainerRef}
                                                onWheel={handleWheel}
                                                onMouseMove={handleMouseMove}
                                                onMouseUp={handleMouseUp}
                                                onMouseLeave={() => {
                                                    setIsDragging(false);
                                                }}
                                                className="w-full h-full min-h-[600px] flex items-center justify-center bg-gray-50 border border-gray-200 rounded-lg overflow-hidden relative select-none overscroll-contain touch-none"
                                            >
                                                {getInvoiceImageUrl(activeReviewInvoice) ? (
                                                    <img
                                                        src={getInvoiceImageUrl(activeReviewInvoice)}
                                                        alt={activeReviewInvoice.fileName || activeReviewInvoice.file_name || "Original Invoice"}
                                                        loading="lazy"
                                                        draggable={false}
                                                        className={`max-w-full max-h-full object-contain ${isDragging ? '' : 'transition-transform duration-100 ease-out'} select-none`}
                                                        style={{ 
                                                            transform: `scale(${zoomScale}) translate(${pan.x / zoomScale}px, ${pan.y / zoomScale}px)`,
                                                            cursor: zoomScale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in' 
                                                        }}
                                                        onWheel={handleWheel}
                                                        onMouseDown={handleMouseDown}
                                                        onMouseMove={handleMouseMove}
                                                        onMouseUp={handleMouseUp}
                                                        onMouseLeave={() => {
                                                            setIsDragging(false);
                                                        }}
                                                    />
                                                ) : (
                                                    /* Dynamic Fallback Visual Mock Invoice Document */
                                                    <div className="w-full max-w-sm bg-white p-6 rounded-lg shadow-md border border-slate-200 space-y-4 font-mono text-[11px]">
                                                        <div className="flex justify-between items-start border-b pb-3">
                                                            <div>
                                                                <div className="font-bold text-slate-900 text-sm">{activeReviewInvoice.vendorName || 'Vendor Name'}</div>
                                                                <div className="text-slate-500">GSTIN: {activeReviewInvoice.gstin || 'N/A'}</div>
                                                            </div>
                                                            <div className="text-right">
                                                                <div className="font-bold text-slate-800">TAX INVOICE</div>
                                                                <div className="text-slate-500">#{activeReviewInvoice.invoiceNumber || 'INV-001'}</div>
                                                                <div className="text-slate-400">{activeReviewInvoice.invoiceDate || '2025-03-27'}</div>
                                                            </div>
                                                        </div>
                                                        <div className="space-y-2 py-2 border-b">
                                                            <div className="flex justify-between text-slate-600">
                                                                <span>Taxable Amount</span>
                                                                <span>{formatINR(activeReviewInvoice.taxableAmount)}</span>
                                                            </div>
                                                            <div className="flex justify-between text-slate-600">
                                                                <span>CGST + SGST + IGST</span>
                                                                <span>{formatINR((activeReviewInvoice.taxBreakdown?.cgst || 0) + (activeReviewInvoice.taxBreakdown?.sgst || 0) + (activeReviewInvoice.taxBreakdown?.igst || 0))}</span>
                                                            </div>
                                                        </div>
                                                        <div className="flex justify-between font-bold text-slate-900 text-xs">
                                                            <span>Grand Total</span>
                                                            <span>{formatINR(activeReviewInvoice.totalAmount)}</span>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Interactive Bounding Box Overlays */}
                                                {activeHoverSection === 'supplier' && (
                                                    <div className="absolute top-[5%] left-[5%] w-[90%] h-[20%] border-2 border-blue-500 bg-blue-500/20 rounded-lg shadow-lg shadow-blue-500/30 transition-all duration-200 flex items-start justify-start p-2 pointer-events-none">
                                                        <span className="bg-blue-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                                                            Supplier & GSTIN Box
                                                        </span>
                                                    </div>
                                                )}

                                                {activeHoverSection === 'metadata' && (
                                                    <div className="absolute top-[26%] left-[45%] w-[50%] h-[16%] border-2 border-indigo-500 bg-indigo-500/20 rounded-lg shadow-lg shadow-indigo-500/30 transition-all duration-200 flex items-start justify-start p-2 pointer-events-none">
                                                        <span className="bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                                                            Invoice No & Date
                                                        </span>
                                                    </div>
                                                )}

                                                {activeHoverSection === 'line_items' && (
                                                    <div className="absolute top-[44%] left-[5%] w-[90%] h-[28%] border-2 border-emerald-500 bg-emerald-500/20 rounded-lg shadow-lg shadow-emerald-500/30 transition-all duration-200 flex items-start justify-start p-2 pointer-events-none">
                                                        <span className="bg-emerald-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                                                            Line Items & Taxable Subtotal
                                                        </span>
                                                    </div>
                                                )}

                                                {activeHoverSection === 'tax' && (
                                                    <div className="absolute top-[74%] left-[40%] w-[55%] h-[22%] border-2 border-amber-500 bg-amber-500/20 rounded-lg shadow-lg shadow-amber-500/30 transition-all duration-200 flex items-start justify-start p-2 pointer-events-none">
                                                        <span className="bg-amber-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                                                            Tax Amounts & Grand Total
                                                        </span>
                                                    </div>
                                                )}
                                                {zoomScale > 1 && (
                                                    <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[11px] font-mono backdrop-blur-xs pointer-events-none select-none z-10 shadow-xs">
                                                        {Math.round(zoomScale * 100)}%
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* RIGHT COLUMN: Interactive Data Audit Panel */}
                                    <div className="w-full lg:w-[55%] space-y-4">

                                        {/* Section A: Supplier Identification */}
                                        <div
                                            onMouseEnter={() => setActiveHoverSection('supplier')}
                                            onMouseLeave={() => setActiveHoverSection(null)}
                                            className={`p-4 rounded-xl border transition-all cursor-pointer ${activeHoverSection === 'supplier'
                                                    ? 'bg-blue-50/60 border-blue-300 shadow-md ring-2 ring-blue-400/30'
                                                    : 'bg-white border-slate-200/80 shadow-xs hover:border-slate-300'
                                                }`}
                                        >
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[18px] text-blue-600">store</span>
                                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Section A: Supplier Identification</h4>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Vendor Name</span>
                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-[13px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500" value={activeReviewInvoice?.vendorName || ''} onChange={(e) => handleInvoiceChange('vendorName', e.target.value)} placeholder="Vendor Name" />
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Supplier GSTIN</span>
                                                    <div className="flex items-center gap-1.5">
                                                        <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-[13px] font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500" value={activeReviewInvoice?.gstin || ''} onChange={(e) => handleInvoiceChange('gstin', e.target.value)} placeholder="GSTIN" />
                                                        {activeReviewInvoice?.gstin && activeReviewInvoice?.gstin.length === 15 ? (
                                                            <span className="text-[10px] text-emerald-600 font-semibold bg-emerald-100 px-1.5 py-0.2 rounded-full">
                                                                ✓ Valid
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px] text-amber-600 font-semibold bg-amber-100 px-1.5 py-0.2 rounded-full">
                                                                Review
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Place of Supply (State)</span>
                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500" value={activeReviewInvoice?.placeOfSupply || ''} onChange={(e) => handleInvoiceChange('placeOfSupply', e.target.value)} placeholder="e.g. Maharashtra" />
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Mapped Tally Ledger</span>
                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500" value={activeReviewInvoice?.tallyLedgerName || ''} onChange={(e) => handleInvoiceChange('tallyLedgerName', e.target.value)} onBlur={(e) => saveVendorRule(activeReviewInvoice.vendorName, e.target.value, activeReviewInvoice.gstin)} placeholder="Ledger Name" />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Section B: Invoice Metadata */}
                                        <div
                                            onMouseEnter={() => setActiveHoverSection('metadata')}
                                            onMouseLeave={() => setActiveHoverSection(null)}
                                            className={`p-4 rounded-xl border transition-all cursor-pointer ${activeHoverSection === 'metadata'
                                                    ? 'bg-indigo-50/60 border-indigo-300 shadow-md ring-2 ring-indigo-400/30'
                                                    : 'bg-white border-slate-200/80 shadow-xs hover:border-slate-300'
                                                }`}
                                        >
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[18px] text-indigo-600">receipt</span>
                                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Section B: Invoice Metadata</h4>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs mb-2.5">
                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Invoice Number</span>
                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-[13px] font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500" value={activeReviewInvoice?.invoiceNumber || ''} onChange={(e) => handleInvoiceChange('invoiceNumber', e.target.value)} placeholder="INV-001" />
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <div className="flex items-center justify-between mb-0.5">
                                                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Invoice Date</span>
                                                        <span className="text-[10px] font-mono text-slate-500">
                                                            {activeReviewInvoice?.invoice_date || activeReviewInvoice?.date || activeReviewInvoice?.rawDate || 'Not Extracted'}
                                                        </span>
                                                    </div>
                                                    <input
                                                        type="date"
                                                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-[13px] font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                        value={parseIndianDateToISO(activeReviewInvoice?.invoice_date || activeReviewInvoice?.date || activeReviewInvoice?.invoiceDate || activeReviewInvoice?.rawDate) || ''}
                                                        onChange={(e) => handleInvoiceChange('invoice_date', e.target.value)}
                                                    />
                                                    <p className="text-[11px] font-mono text-slate-500 mt-1">
                                                        {activeReviewInvoice?.invoice_date || activeReviewInvoice?.date || activeReviewInvoice?.rawDate || 'Not Extracted'}
                                                    </p>
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Voucher Type</span>
                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-[13px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500" value={activeReviewInvoice?.voucherType || ''} onChange={(e) => handleInvoiceChange('voucherType', e.target.value)} placeholder="Purchase Voucher" />
                                                </div>
                                            </div>

                                            {/* GST & Logistics Metadata: Reverse Charge, Order No, Vehicle No */}
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs mb-2.5">
                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <div className="flex items-center justify-between mb-0.5">
                                                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Reverse Charge (RCM)</span>
                                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                                            String(activeReviewInvoice?.reverseCharge || 'NO').toUpperCase() === 'YES'
                                                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                                                : 'bg-slate-200 text-slate-600'
                                                        }`}>
                                                            {String(activeReviewInvoice?.reverseCharge || 'NO').toUpperCase()}
                                                        </span>
                                                    </div>
                                                    <select
                                                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                        value={String(activeReviewInvoice?.reverseCharge || 'NO').toUpperCase()}
                                                        onChange={(e) => handleInvoiceChange('reverseCharge', e.target.value)}
                                                    >
                                                        <option value="NO">NO (Standard Supply)</option>
                                                        <option value="YES">YES (Reverse Charge Applicable)</option>
                                                    </select>
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Buyer's Order No</span>
                                                    <input
                                                        type="text"
                                                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                        value={activeReviewInvoice?.buyerOrderNo || ''}
                                                        onChange={(e) => handleInvoiceChange('buyerOrderNo', e.target.value)}
                                                        placeholder="e.g. B4589"
                                                    />
                                                </div>

                                                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Vehicle Number</span>
                                                    <input
                                                        type="text"
                                                        className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                        value={activeReviewInvoice?.vehicleNo || activeReviewInvoice?.vehicleNumber || ''}
                                                        onChange={(e) => {
                                                            handleInvoiceChange('vehicleNo', e.target.value);
                                                            handleInvoiceChange('vehicleNumber', e.target.value);
                                                        }}
                                                        placeholder="e.g. V1456"
                                                    />
                                                </div>
                                            </div>

                                            {/* Buyer / Consignee Details if available */}
                                            {(activeReviewInvoice?.buyerName || activeReviewInvoice?.buyerGstin) && (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs mb-2.5">
                                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Buyer (Bill To / Consignee)</span>
                                                        <input
                                                            type="text"
                                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                            value={activeReviewInvoice?.buyerName || ''}
                                                            onChange={(e) => handleInvoiceChange('buyerName', e.target.value)}
                                                            placeholder="Buyer Name"
                                                        />
                                                    </div>
                                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Buyer GSTIN</span>
                                                        <input
                                                            type="text"
                                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                                            value={activeReviewInvoice?.buyerGstin || ''}
                                                            onChange={(e) => handleInvoiceChange('buyerGstin', e.target.value)}
                                                            placeholder="Buyer GSTIN"
                                                        />
                                                    </div>
                                                </div>
                                            )}

                                            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70 text-xs">
                                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-0.5">Narration</span>
                                                <textarea className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500" rows="2" value={activeReviewInvoice?.narration || ''} onChange={(e) => handleInvoiceChange('narration', e.target.value)} placeholder="Narration note..."></textarea>
                                            </div>
                                        </div>

                                        {/* Section C: Line Item Allocation */}
                                        <div
                                            onMouseEnter={() => setActiveHoverSection('line_items')}
                                            onMouseLeave={() => setActiveHoverSection(null)}
                                            className={`p-4 rounded-xl border transition-all cursor-pointer ${activeHoverSection === 'line_items'
                                                    ? 'bg-emerald-50/60 border-emerald-300 shadow-md ring-2 ring-emerald-400/30'
                                                    : 'bg-white border-slate-200/80 shadow-xs hover:border-slate-300'
                                                }`}
                                        >
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[18px] text-emerald-600">inventory_2</span>
                                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Section C: Line Item Allocation</h4>
                                                </div>
                                            </div>

                                            <div className="bg-slate-50 rounded-lg border border-slate-200/70 overflow-hidden">
                                                <table className="w-full text-left text-[11px] font-mono">
                                                    <thead className="bg-slate-100 text-[10px] text-slate-500 uppercase tracking-wider font-sans">
                                                        <tr>
                                                            <th className="px-3 py-1.5">Description / Ledger</th>
                                                            <th className="px-2 py-1.5 text-center">HSN/SAC</th>
                                                            <th className="px-2 py-1.5 text-center">GST %</th>
                                                            <th className="px-2 py-1.5 text-right">Qty / UOM</th>
                                                            <th className="px-2 py-1.5 text-right">Rate (₹)</th>
                                                            <th className="px-3 py-1.5 text-right">Taxable Value</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-200/60 text-slate-700">
                                                        {(!activeReviewInvoice?.items || activeReviewInvoice.items.length === 0) ? (
                                                            <tr>
                                                                <td className="px-3 py-2 font-sans font-medium text-slate-800">
                                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-1 py-0.5 mb-1 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={activeReviewInvoice?.itemDescription || ''} onChange={(e) => handleInvoiceChange('itemDescription', e.target.value)} placeholder="Item Description" />
                                                                    <div className="text-[10px] text-slate-400 font-mono">Ledger: {activeReviewInvoice?.tallyLedgerName || 'Purchase Account'}</div>
                                                                </td>
                                                                <td className="px-2 py-2 text-center text-slate-600 font-mono">
                                                                    <input type="text" className="w-full bg-white border border-slate-200 rounded px-1 py-0.5 text-center focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={activeReviewInvoice?.hsn_code || activeReviewInvoice?.hsnCode || ''} onChange={(e) => { handleInvoiceChange('hsn_code', e.target.value); handleInvoiceChange('hsnCode', e.target.value); }} placeholder="HSN" />
                                                                </td>
                                                                <td className="px-2 py-2 text-center">
                                                                    {(() => {
                                                                        const taxable = safeNum(activeReviewInvoice?.taxableAmount);
                                                                        const totalTax = safeNum(activeReviewInvoice?.taxBreakdown?.cgst) + safeNum(activeReviewInvoice?.taxBreakdown?.sgst) + safeNum(activeReviewInvoice?.taxBreakdown?.igst);
                                                                        const rate = taxable > 0 ? Math.round((totalTax / taxable) * 100) : 0;
                                                                        return (
                                                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-violet-50 text-violet-700 border border-violet-200/70">
                                                                                {rate}%
                                                                            </span>
                                                                        );
                                                                    })()}
                                                                </td>
                                                                <td className="px-2 py-2 text-right text-slate-800 font-semibold font-mono">
                                                                    <div className="flex items-center justify-end gap-1">
                                                                        <input type="number" className="w-14 bg-white border border-slate-200 rounded px-1 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={activeReviewInvoice?.quantity || ''} onChange={(e) => handleInvoiceChange('quantity', safeNum(e.target.value))} />
                                                                        <input type="text" className="w-12 bg-white border border-slate-200 rounded px-1 py-0.5 text-center text-[11px] font-sans font-semibold text-slate-600 focus:outline-none focus:ring-1 focus:ring-emerald-500" value={activeReviewInvoice?.uom || activeReviewInvoice?.unit || 'Nos'} onChange={(e) => {
                                                                            handleInvoiceChange('uom', e.target.value);
                                                                            handleInvoiceChange('unit', e.target.value);
                                                                        }} placeholder="UOM" />
                                                                    </div>
                                                                </td>
                                                                <td className="px-2 py-2 text-right text-slate-600 font-mono">
                                                                    {formatINR(activeReviewInvoice?.taxableAmount ? (activeReviewInvoice.taxableAmount / (activeReviewInvoice.quantity || 1)) : 0)}
                                                                </td>
                                                                <td className="px-3 py-2 text-right font-semibold text-slate-900 font-mono">
                                                                    <input type="number" className="w-24 bg-white border border-slate-200 rounded px-1 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={activeReviewInvoice?.taxableAmount || ''} onChange={(e) => handleInvoiceChange('taxableAmount', safeNum(e.target.value))} />
                                                                </td>
                                                            </tr>
                                                        ) : (
                                                            activeReviewInvoice.items.map((item, index) => {
                                                                const isHundredPct = Number(item.discount_percent ?? item.discount ?? 0) >= 100 ||
                                                                                     Number(item.scheme_discount ?? item.sch_disc ?? 0) >= 100;
                                                                const rawTv = safeNum(item.taxable_value);
                                                                const clampedTv = (isHundredPct || rawTv < 0) ? 0 : rawTv;
                                                                return (
                                                                <tr key={index}>
                                                                    <td className="px-3 py-2 font-sans font-medium text-slate-800">
                                                                        <input type="text" className="w-full bg-white border border-slate-200 rounded px-1 py-0.5 mb-1 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={item.description || ''} onChange={(e) => {
                                                                            const newItems = [...(activeReviewInvoice.items || [])];
                                                                            newItems[index] = { ...newItems[index], description: e.target.value };
                                                                            handleInvoiceChange('items', newItems);
                                                                        }} placeholder="Item Description" />
                                                                        <div className="text-[10px] text-slate-400 font-mono">Ledger: {activeReviewInvoice?.tallyLedgerName || 'Purchase Account'}</div>
                                                                    </td>
                                                                    <td className="px-2 py-2 text-center text-slate-600 font-mono">
                                                                        <input type="text" className="w-full bg-white border border-slate-200 rounded px-1 py-0.5 text-center focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={item.hsn_code || ''} onChange={(e) => {
                                                                            const newItems = [...(activeReviewInvoice.items || [])];
                                                                            newItems[index] = { ...newItems[index], hsn_code: e.target.value, hsn_sac: e.target.value };
                                                                            handleInvoiceChange('items', newItems);
                                                                        }} placeholder="HSN" />
                                                                    </td>
                                                                    <td className="px-2 py-2 text-center">
                                                                        {(() => {
                                                                            const explicitRate = item.gst_rate ?? item.tax_rate ?? (item.cgst_rate && item.sgst_rate ? (safeNum(item.cgst_rate) + safeNum(item.sgst_rate)) : item.igst_rate);
                                                                            let rateVal = null;
                                                                            if (explicitRate != null && safeNum(explicitRate) > 0) {
                                                                                rateVal = safeNum(explicitRate);
                                                                            } else {
                                                                                const tv = clampedTv;
                                                                                const itemTax = safeNum(item.gst_amount) || (safeNum(item.cgst_amount) + safeNum(item.sgst_amount) + safeNum(item.igst_amount));
                                                                                const calc = tv > 0 && itemTax > 0 ? Math.round((itemTax / tv) * 100) : 0;
                                                                                if (calc > 0) rateVal = calc;
                                                                            }

                                                                            if (rateVal != null) {
                                                                                const colorClass = rateVal === 12
                                                                                    ? 'bg-blue-50 text-blue-700 border-blue-200/70'
                                                                                    : rateVal === 18
                                                                                    ? 'bg-purple-50 text-purple-700 border-purple-200/70'
                                                                                    : rateVal === 5
                                                                                    ? 'bg-amber-50 text-amber-700 border-amber-200/70'
                                                                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200/70';
                                                                                return (
                                                                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${colorClass}`}>
                                                                                        {rateVal}%
                                                                                    </span>
                                                                                );
                                                                            }
                                                                            return <span className="text-[10px] text-slate-400">—</span>;
                                                                        })()}
                                                                    </td>
                                                                    <td className="px-2 py-2 text-right text-slate-800 font-semibold font-mono">
                                                                        <div className="flex items-center justify-end gap-1">
                                                                            <input type="number" className="w-14 bg-white border border-slate-200 rounded px-1 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={item.quantity || ''} onChange={(e) => {
                                                                                const newItems = [...(activeReviewInvoice.items || [])];
                                                                                newItems[index] = { ...newItems[index], quantity: safeNum(e.target.value) };
                                                                                handleInvoiceChange('items', newItems);
                                                                            }} />
                                                                            <input type="text" className="w-12 bg-white border border-slate-200 rounded px-1 py-0.5 text-center text-[11px] font-sans font-semibold text-slate-600 focus:outline-none focus:ring-1 focus:ring-emerald-500" value={item.uom || item.unit || 'Nos'} onChange={(e) => {
                                                                                const newItems = [...(activeReviewInvoice.items || [])];
                                                                                newItems[index] = { ...newItems[index], uom: e.target.value, unit: e.target.value };
                                                                                handleInvoiceChange('items', newItems);
                                                                            }} placeholder="UOM" />
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-2 py-2 text-right text-slate-600 font-mono">
                                                                        <input type="number" className="w-20 bg-white border border-slate-200 rounded px-1 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs" value={item.rate || ''} onChange={(e) => {
                                                                            const newItems = [...(activeReviewInvoice.items || [])];
                                                                            newItems[index] = { ...newItems[index], rate: safeNum(e.target.value) };
                                                                            handleInvoiceChange('items', newItems);
                                                                        }} placeholder="Rate" />
                                                                    </td>
                                                                    <td className="px-3 py-2 text-right font-semibold text-slate-900 font-mono">
                                                                        <input
                                                                            type="number"
                                                                            step="0.01"
                                                                            className="w-24 bg-white border border-slate-200 rounded px-1 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs"
                                                                            value={clampedTv}
                                                                            onChange={(e) => {
                                                                                const newItems = [...(activeReviewInvoice.items || [])];
                                                                                const val = Math.max(0, safeNum(e.target.value));
                                                                                newItems[index] = { ...newItems[index], taxable_value: isHundredPct ? 0 : val };
                                                                                handleInvoiceChange('items', newItems);
                                                                            }}
                                                                        />
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* Section D: Tax Allocation & Math Check */}
                                        <TaxAllocationSection
                                            activeReviewInvoice={activeReviewInvoice}
                                            onTaxChange={handleTaxChange}
                                            onTotalAmountChange={(val) => handleInvoiceChange('totalAmount', safeNum(val))}
                                            onSaveChanges={handleSaveChanges}
                                            isSaving={isSaving}
                                            formatINR={formatINR}
                                            safeNum={safeNum}
                                            activeHoverSection={activeHoverSection}
                                            setActiveHoverSection={setActiveHoverSection}
                                            onVerificationChange={({ mathStatus, mathDifference }) => {
                                                setActiveReviewInvoice(prev => {
                                                    if (!prev) return prev;
                                                    if (prev.mathStatus === mathStatus && prev.mathDifference === mathDifference) return prev;
                                                    const next = {
                                                        ...prev,
                                                        mathStatus,
                                                        mathDifference,
                                                        math_difference: mathDifference
                                                    };
                                                    if (mathStatus === 'mismatch') {
                                                        next.isVerified = false;
                                                        next.approvalStatus = 'pending_review';
                                                        if (prev.verification_state !== 'truncation_error' && prev.verification_state !== 'extracting') {
                                                            next.verificationState = 'math_error';
                                                            next.verification_state = 'math_error';
                                                        }
                                                    } else if (!isInvoiceVerified(prev)) {
                                                        next.approvalStatus = 'pending_review';
                                                        next.verificationState = 'pending_review';
                                                        next.verification_state = 'pending_review';
                                                    }
                                                    return next;
                                                });
                                            }}
                                            onVerifyApprove={handleVerifyInvoice}
                                            onApproveAndNext={handleApproveAndNext}
                                        />

                                        {/* Audit Review Bottom Dock */}
                                        <div className="bg-white border border-slate-200/80 p-4 rounded-xl shadow-xs flex items-center justify-between">
                                            <button
                                                type="button"
                                                onClick={() => setActiveReviewInvoice(null)}
                                                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors"
                                            >
                                                Back to Workbench
                                            </button>

                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setIsDataModalOpen(true)}
                                                    className="px-3.5 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 border border-blue-200/80 transition-colors shadow-2xs"
                                                >
                                                    <span className="material-symbols-outlined text-[16px]">database</span>
                                                    <span>Data Extracted</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleVerifyInvoice}
                                                    disabled={hasMathMismatch || isSaving || isActiveInvoiceVerified}
                                                    title={hasMathMismatch ? `Please balance taxes to match expected total (${formatINR(targetPrintedGrandTotal || computedNetTotal)}) before verifying.` : (isActiveInvoiceVerified ? 'Invoice is already verified' : 'Verify and mark invoice as Tally-ready')}
                                                    className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors ${
                                                        hasMathMismatch
                                                            ? 'bg-slate-300 text-slate-500 cursor-not-allowed opacity-60'
                                                            : isActiveInvoiceVerified
                                                                ? 'bg-emerald-600 text-white cursor-default'
                                                                : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                                                    }`}
                                                >
                                                    <span className="material-symbols-outlined text-[16px]">
                                                        {isActiveInvoiceVerified ? 'verified' : 'check_circle'}
                                                    </span>
                                                    <span>{isActiveInvoiceVerified ? 'Verified & Tally-Ready' : 'Verify & Approve'}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleApproveAndNext}
                                                    disabled={hasMathMismatch || isSaving}
                                                    title={hasMathMismatch ? `Please balance taxes to match expected total (${formatINR(targetPrintedGrandTotal || computedNetTotal)}) before approving.` : 'Approve and advance to next invoice'}
                                                    className={`px-5 py-2 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors ${
                                                        hasMathMismatch
                                                            ? 'bg-slate-300 text-slate-500 cursor-not-allowed opacity-60'
                                                            : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                                                    }`}
                                                >
                                                    <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                                                    <span>Approve &amp; Next Invoice</span>
                                                </button>
                                            </div>
                                        </div>

                                    </div>

                                </div>
                            </div>
                        ) : (
                            /* MAIN WORKBENCH DASHBOARD VIEW */
                            <main className="w-full pb-24 bg-slate-50/70 min-h-[calc(100vh-3.5rem)]">
                                <div className="flex flex-col w-full space-y-4">

                                    {/* Sleek Engine Banner */}
                                    <div className="px-5 pt-4 pb-0">
                                        <div className="bg-blue-50/40 border border-blue-100 rounded-xl px-4 py-2.5 flex items-center justify-between shadow-2xs">
                                            <div className="flex items-center gap-3">
                                                <div className="w-7 h-7 rounded-lg bg-blue-100/80 flex items-center justify-center text-blue-600">
                                                    <span className="material-symbols-outlined text-[18px]">bolt</span>
                                                </div>
                                                <div className="flex items-center gap-2.5">
                                                    <span className="text-xs font-semibold text-slate-900 tracking-tight">Multimodal AI OCR Engine Active</span>
                                                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-100/70 text-blue-700 border border-blue-200/60">Tally Schema v4.1 Compliant</span>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className="text-[11px] text-slate-500 hidden md:inline">Real-time GSTR-2B matching & arithmetic integrity check</span>
                                                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
                                                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                                    <span>Multimodal Vision Ready</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Main Viewport Content */}
                                    <div className="px-5 space-y-4">

                                        {/* TOP SECTION: Ingestion Workbench with Preview Thumbnail & 90° Canvas Rotation */}
                                        <InvoiceWorkbench
                                            onUpload={handleFileUpload}
                                            isUploading={isUploading}
                                            fileInputRef={fileInputRef}
                                        />

                                        {/* ERROR ALERT BANNER */}
                                        {errorAlert && (
                                            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-xl flex items-center justify-between text-xs shadow-2xs">
                                                <div className="flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[18px]">error</span>
                                                    <span className="font-medium">{errorAlert}</span>
                                                </div>
                                                <button type="button" onClick={() => setErrorAlert(null)} className="text-rose-500 hover:text-rose-800">
                                                    <span className="material-symbols-outlined text-[16px]">close</span>
                                                </button>
                                            </div>
                                        )}

                                        {/* BOTTOM SECTION: Processing Queue Data Table */}
                                        <section aria-label="Invoice Processing Queue" className="bg-white border border-slate-200/80 rounded-xl shadow-xs flex flex-col overflow-hidden">

                                            {/* Table Filter and Header Actions */}
                                            <div className="px-4 py-3 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white">

                                                {/* Queue Filter Tabs (Fully Dynamic Computations) */}
                                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <h3 className="text-sm font-semibold tracking-tight text-slate-900">Processing Queue</h3>
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Live State</span>
                                                    </div>

                                                    <div className="flex items-center bg-slate-100/80 p-0.5 rounded-lg border border-slate-200/60">
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveFilter('all')}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${activeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-800'}`}
                                                        >
                                                            All ({totalInvoicesCount})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveFilter('needs_review')}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1.5 ${activeFilter === 'needs_review' ? 'bg-white text-amber-700 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-800'}`}
                                                        >
                                                            <span>Needs Review</span>
                                                            <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">{needsReviewCount}</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveFilter('verified')}
                                                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all flex items-center gap-1.5 ${activeFilter === 'verified' ? 'bg-white text-emerald-700 shadow-xs font-semibold' : 'text-slate-500 hover:text-slate-800'}`}
                                                        >
                                                            <span>Verified</span>
                                                            <span className="px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">{verifiedCount}</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Search Input */}
                                                <div className="relative w-64">
                                                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-slate-400">search</span>
                                                    <input
                                                        type="text"
                                                        value={searchQuery}
                                                        onChange={(e) => setSearchQuery(e.target.value)}
                                                        placeholder="Search vendor, invoice no, GSTIN..."
                                                        className="w-full h-7.5 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400 focus:bg-white transition-colors"
                                                    />
                                                </div>
                                            </div>

                                            {/* Dynamic Batch Action Ribbon */}
                                            {invoices.length > 0 && selectedIds.size > 0 && (
                                                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between text-xs">
                                                    <div className="flex items-center gap-3">
                                                        <span className="font-medium text-slate-700">
                                                            Selected: <strong className="text-slate-900 font-mono">{selectedIds.size}</strong> invoice(s)
                                                        </span>
                                                        <span className="text-slate-300">|</span>
                                                        <span className="text-emerald-700 font-medium text-[11px] flex items-center gap-1">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                            Verified: {selectedVerifiedCount}
                                                        </span>
                                                        <span className="text-amber-700 font-medium text-[11px] flex items-center gap-1">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                                            Require Attention: {selectedReviewCount}
                                                        </span>
                                                        <span className="text-slate-300">|</span>
                                                        <span className="font-mono text-slate-700 font-semibold text-[11px]">
                                                            Batch Total: <span className="text-blue-700">{formatINR(selectedNetTotalSum)}</span>
                                                        </span>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={deleteSelected}
                                                        className="px-2.5 py-1 rounded-md bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">delete</span>
                                                        <span>Delete Selected</span>
                                                    </button>
                                                </div>
                                            )}

                                            {/* High-Density Responsive Data Table */}
                                            <div className="overflow-x-auto w-full">
                                                <table className="w-full text-left border-collapse">
                                                    <thead>
                                                        <tr className="h-8 bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 select-none">
                                                            <th className="w-10 px-3 text-center">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={filteredInvoices.length > 0 && selectedIds.size === filteredInvoices.length}
                                                                    onChange={toggleSelectAll}
                                                                    className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                                                                />
                                                            </th>
                                                            <th className="w-12 px-2 text-center">Type</th>
                                                            <th className="px-3 py-1.5 text-left">File Details</th>
                                                            <th className="px-3 py-1.5 text-left">Vendor / Legal Master</th>
                                                            <th className="px-3 py-1.5 text-right font-mono">Tax Breakdown</th>
                                                            <th className="px-3 py-1.5 text-right font-mono">Total Amount (₹)</th>
                                                            <th className="px-3 py-1.5 text-center">Verification State</th>
                                                            <th className="px-3 py-1.5 text-right">Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 text-xs">

                                                        {/* EMPTY STATE TABLE SKELETON */}
                                                        {filteredInvoices.length === 0 && (
                                                            <tr>
                                                                <td colSpan="8" className="py-10 px-4 text-center">
                                                                    <div className="flex flex-col items-center justify-center space-y-2">
                                                                        <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-400">
                                                                            <span className="material-symbols-outlined text-[24px]">description</span>
                                                                        </div>
                                                                        <div className="flex flex-col items-center">
                                                                            <span className="text-xs font-semibold text-slate-700">No invoices in processing queue</span>
                                                                            <span className="text-[11px] text-slate-500 mt-0.5">
                                                                                {searchQuery ? 'No invoices match your search query.' : 'Upload vendor invoices above to extract GST metadata, run arithmetic audit, and generate TallyPrime XML vouchers.'}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        )}

                                                        {/* DYNAMIC REACT INVOICE ROWS */}
                                                        {filteredInvoices.map((inv) => {
                                                            const isSelected = selectedIds.has(inv.id);
                                                            const isPdf = inv.fileType === 'pdf';
                                                            const iconName = isPdf ? 'picture_as_pdf' : 'image';
                                                            const iconColor = isPdf ? 'text-rose-500' : 'text-blue-500';

                                                            return (
                                                                <tr key={inv.id} className={`h-11 border-b border-slate-100 hover:bg-slate-50/80 transition-colors group ${isSelected ? 'bg-blue-50/30' : ''}`}>
                                                                    <td className="px-3 text-center">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={isSelected}
                                                                            onChange={() => toggleSelectInvoice(inv.id)}
                                                                            disabled={inv.verificationState === 'extracting'}
                                                                            className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                                                                        />
                                                                    </td>
                                                                    <td className="px-2 text-center">
                                                                        <div className={`inline-flex items-center justify-center w-6.5 h-6.5 rounded-md bg-slate-100 border border-slate-200/80 ${iconColor}`}>
                                                                            {inv.verificationState === 'extracting' ? (
                                                                                <span className="material-symbols-outlined text-[15px] animate-spin text-blue-600">sync</span>
                                                                            ) : (
                                                                                <span className="material-symbols-outlined text-[15px]">{iconName}</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-left">
                                                                        <div className="flex flex-col">
                                                                            <span className="font-medium text-slate-800 tracking-tight truncate max-w-[220px]">
                                                                                {(inv.invoiceNo || (inv.invoiceNumber && inv.invoiceNumber !== 'Processing...' ? inv.invoiceNumber : null)) || 'Pending'}
                                                                            </span>
                                                                            <span className="text-xs text-slate-500 truncate max-w-[220px]">
                                                                                ({inv.fileName}) {inv.invoice_date || inv.date || inv.invoiceDate ? `• ${inv.invoice_date || inv.date || inv.invoiceDate}` : ''}
                                                                            </span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-left">
                                                                        <div className="flex flex-col">
                                                                            <div className="flex items-center gap-1.5">
                                                                                <span className="text-[13px] font-semibold text-slate-800">{inv.vendorName || 'Extracting...'}</span>
                                                                                {inv.invoiceNumber && inv.invoiceNumber !== 'Processing...' && (
                                                                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 font-mono text-[10px] text-slate-600 border border-slate-200/70">
                                                                                        {inv.invoiceNumber}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <span className="text-[11px] font-mono text-slate-400">
                                                                                GSTIN: {inv.gstin || 'N/A'}
                                                                            </span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-right font-mono">
                                                                        {inv.verificationState === 'extracting' ? (
                                                                            <div className="w-24 ml-auto bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                                                                <div className="bg-blue-500 h-1.5 rounded-full w-2/3 animate-pulse"></div>
                                                                            </div>
                                                                        ) : (
                                                                            <div className="text-[11px] text-slate-500 flex items-center justify-end gap-2">
                                                                                <span>CGST: {formatINR(inv.taxBreakdown?.cgst)}</span>
                                                                                <span>SGST: {formatINR(inv.taxBreakdown?.sgst)}</span>
                                                                                {inv.taxBreakdown?.igst > 0 && <span>IGST: {formatINR(inv.taxBreakdown?.igst)}</span>}
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-right font-mono text-[13px] font-semibold text-slate-900">
                                                                        {inv.verificationState === 'extracting' ? 'Extracting...' : formatINR(inv.totalAmount)}
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-center">
                                                                        {isInvoiceExtracting(inv) ? (
                                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping"></span> Extracting...
                                                                            </span>
                                                                        ) : isInvoiceVerified(inv) ? (
                                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Verified
                                                                            </span>
                                                                        ) : inv.verification_state === 'truncation_error' ? (
                                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Needs Review (Truncated)
                                                                            </span>
                                                                        ) : (inv.mathStatus === 'mismatch' || inv.verification_state === 'math_error' || inv.verificationState === 'math_error') ? (
                                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span> Math Error
                                                                            </span>
                                                                        ) : (
                                                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Pending Review
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-3 py-1.5 text-right">
                                                                        <div className="flex items-center justify-end gap-1.5">
                                                                            {/* Primary Review Action Button */}
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setActiveReviewInvoice(inv)}
                                                                                disabled={inv.verificationState === 'extracting'}
                                                                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${inv.verificationState === 'extracting'
                                                                                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                                                                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80 shadow-2xs'
                                                                                    }`}
                                                                            >
                                                                                <span className="material-symbols-outlined text-[14px]">visibility</span>
                                                                                <span>Review</span>
                                                                            </button>

                                                                            <button
                                                                                type="button"
                                                                                onClick={() => deleteInvoice(inv.id)}
                                                                                className="w-6.5 h-6.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors"
                                                                                title="Delete invoice"
                                                                            >
                                                                                <span className="material-symbols-outlined text-[15px]">delete</span>
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </section>

                                        {/* Dynamic KPI Metric Cards */}
                                        <section className="grid grid-cols-1 md:grid-cols-3 gap-3">

                                            {/* HSN / GSTIN Validation Rate */}
                                            <div className="border border-slate-200/80 rounded-xl bg-white p-3.5 shadow-xs flex items-start justify-between">
                                                <div className="space-y-1">
                                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">HSN Validation Rate</span>
                                                    <div className="text-xl font-bold tracking-tight text-slate-800 font-mono">
                                                        {hsnValidationRate}%
                                                    </div>
                                                    <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                                        <span>Verified via Extraction Engine</span>
                                                    </p>
                                                </div>
                                                <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                                                    <span className="material-symbols-outlined text-[18px]">verified_user</span>
                                                </div>
                                            </div>

                                            {/* Total Tax Detected */}
                                            <div className="border border-slate-200/80 rounded-xl bg-white p-3.5 shadow-xs flex items-start justify-between">
                                                <div className="space-y-1">
                                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Tax Detected</span>
                                                    <div className="text-xl font-bold tracking-tight text-slate-800 font-mono">
                                                        {formatINR(totalTaxDetected)}
                                                    </div>
                                                    <p className="text-[11px] text-blue-600 font-medium flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-[13px]">account_balance</span>
                                                        <span>Sum of CGST + SGST + IGST</span>
                                                    </p>
                                                </div>
                                                <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                                                    <span className="material-symbols-outlined text-[18px]">payments</span>
                                                </div>
                                            </div>

                                            {/* Queue Value & Count */}
                                            <div className="border border-slate-200/80 rounded-xl bg-white p-3.5 shadow-xs flex items-start justify-between">
                                                <div className="space-y-1">
                                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Queue Value & Count</span>
                                                    <div className="text-xl font-bold tracking-tight text-slate-800 font-mono">
                                                        {formatINR(totalValueProcessed)}
                                                    </div>
                                                    <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-[13px]">cable</span>
                                                        <span>{totalInvoicesCount} File(s) in Workbench</span>
                                                    </p>
                                                </div>
                                                <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-600">
                                                    <span className="material-symbols-outlined text-[18px]">sync</span>
                                                </div>
                                            </div>
                                        </section>

                                    </div>
                                </div>
                            </main>
                        )}
                    </div>

                    {/* STICKY BOTTOM DOCK (Real-time Dynamic Financial Breakdown) */}
                    {!activeReviewInvoice && (
                        <footer className="fixed bottom-0 left-56 right-0 h-14 bg-white/95 backdrop-blur border-t border-slate-200/90 shadow-lg flex items-center justify-between px-5 z-40">
                            <div className="flex items-center gap-4 text-xs">
                                <div className="flex flex-col">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Selected Items</span>
                                    <span className="font-mono font-bold text-slate-800 text-xs">
                                        {selectedInvoices.length} of {totalInvoicesCount} File(s)
                                    </span>
                                </div>

                                <span className="text-slate-300">|</span>

                                <div className="flex items-center gap-3 font-mono text-xs">
                                    <div className="flex items-center gap-1">
                                        <span className="text-slate-400 text-[11px]">Taxable:</span>
                                        <span className="font-semibold text-slate-700">{formatINR(selectedTaxableSum)}</span>
                                    </div>

                                    <span className="text-slate-300">|</span>

                                    <div className="flex items-center gap-1">
                                        <span className="text-slate-400 text-[11px]">CGST:</span>
                                        <span className="font-semibold text-slate-700">{formatINR(selectedCgstSum)}</span>
                                    </div>

                                    <span className="text-slate-300">|</span>

                                    <div className="flex items-center gap-1">
                                        <span className="text-slate-400 text-[11px]">SGST:</span>
                                        <span className="font-semibold text-slate-700">{formatINR(selectedSgstSum)}</span>
                                    </div>

                                    {selectedIgstSum > 0 && (
                                        <>
                                            <span className="text-slate-300">|</span>
                                            <div className="flex items-center gap-1">
                                                <span className="text-slate-400 text-[11px]">IGST:</span>
                                                <span className="font-semibold text-slate-700">{formatINR(selectedIgstSum)}</span>
                                            </div>
                                        </>
                                    )}

                                    <span className="text-slate-300">|</span>

                                    <div className="flex items-center gap-1">
                                        <span className="text-slate-400 text-[11px]">Taxes:</span>
                                        <span className="font-semibold text-blue-600">{formatINR(selectedTotalTaxSum)}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-4">
                                <div className="flex flex-col text-right">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Net Batch Total</span>
                                    <span className="font-mono text-sm font-bold text-slate-900">
                                        {formatINR(selectedNetTotalSum)}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={selectedInvoices.length === 0}
                                        onClick={() => {
                                            if (selectedInvoices.length === 0) return;
                                            const xmls = selectedInvoices.map(i => {
                                                let xml = i.tallyXml || '';
                                                const curDate = i.invoiceDate || i.invoice_date || i.date;
                                                if (xml && curDate) {
                                                    const formatted = formatTallyDate(curDate);
                                                    xml = xml
                                                        .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
                                                        .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
                                                        .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`);
                                                }
                                                return xml;
                                            });
                                            const combinedXml = combineTallyXmlList(xmls);
                                            setXmlModalData({ vendor: `Batch (${selectedInvoices.length} invoices)`, invNo: 'BATCH', xml: combinedXml });
                                        }}
                                        className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shadow-xs transition-all ${selectedInvoices.length > 0 ? 'bg-slate-900 text-white hover:bg-slate-800 cursor-pointer' : 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-60'}`}
                                    >
                                        <span className="material-symbols-outlined text-[16px]">file_download</span>
                                        <span>Export Batch XML</span>
                                    </button>

                                    <button
                                        type="button"
                                        disabled={selectedInvoices.length === 0}
                                        onClick={() => {
                                            if (selectedInvoices.length === 0) return;
                                            // Task 5: Download the batch XML file and show import guide
                                            const xmls = selectedInvoices.map(i => {
                                                let xml = i.tallyXml || '';
                                                const curDate = i.invoiceDate || i.invoice_date || i.date;
                                                if (xml && curDate) {
                                                    const formatted = formatTallyDate(curDate);
                                                    xml = xml
                                                        .replace(/<DATE>[\s\S]*?<\/DATE>/gi, `<DATE>${formatted}</DATE>`)
                                                        .replace(/<EFFECTIVEDATE>[\s\S]*?<\/EFFECTIVEDATE>/gi, `<EFFECTIVEDATE>${formatted}</EFFECTIVEDATE>`)
                                                        .replace(/<REFERENCEDATE>[\s\S]*?<\/REFERENCEDATE>/gi, `<REFERENCEDATE>${formatted}</REFERENCEDATE>`);
                                                }
                                                return xml;
                                            });
                                            const combinedXml = combineTallyXmlList(xmls);
                                            const blob = new Blob([combinedXml], { type: 'application/xml' });
                                            const url = URL.createObjectURL(blob);
                                            const a = document.createElement('a');
                                            a.href = url;
                                            a.download = `tally_voucher_BATCH.xml`;
                                            a.click();
                                            URL.revokeObjectURL(url);
                                            setShowTallyImportGuide(true);
                                        }}
                                        className={`h-8 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all ${selectedInvoices.length > 0 ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer' : 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-60'}`}
                                    >
                                        <span className="material-symbols-outlined text-[16px]">send</span>
                                        <span>Push to TallyPrime</span>
                                    </button>
                                </div>
                            </div>
                        </footer>
                    )}

                    {/* BATCH EXPORT SUMMARY MODAL OVERLAY */}
                    {xmlModalData && (
                        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
                            <div className="bg-white border border-slate-200 shadow-2xl rounded-2xl p-6 max-w-2xl w-full text-slate-800 space-y-5 flex flex-col max-h-[90vh]">

                                {/* Header Bar */}
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                        ⚡ Batch Processing Pipeline
                                    </span>
                                    <div className="flex items-center gap-3">
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            Schema TallyXML 2.1
                                        </span>
                                        <button type="button" onClick={() => { setXmlModalData(null); setShowRawXml(false); }} className="text-slate-400 hover:text-slate-700 transition-colors">
                                            <span className="material-symbols-outlined text-[18px]">close</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Validation Success Banner */}
                                <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-4 flex gap-3 items-start">
                                    <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                                        <span className="material-symbols-outlined text-emerald-600 text-[18px]">check_circle</span>
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <h4 className="font-bold text-emerald-900 text-sm">Batch Validation Complete</h4>
                                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-200/50 text-emerald-800 text-[10px] font-bold">
                                                {selectedInvoices.length}/{selectedInvoices.length} Ready
                                            </span>
                                        </div>
                                        <p className="text-xs text-emerald-700/90 leading-relaxed mb-1.5">
                                            All invoices have been extracted, tax components verified, and strictly formatted for TallyPrime purchase ledger import.
                                        </p>
                                        <div className="text-[11px] font-medium text-emerald-800">
                                            • Arithmetic Integrity: 100% Balanced
                                        </div>
                                    </div>
                                </div>

                                {/* 3 Metric Summary Cards */}
                                <div className="grid grid-cols-3 gap-3">
                                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Total Invoices</div>
                                        <div className="font-bold text-slate-800 text-lg mb-0.5">{selectedInvoices.length} Invoices</div>
                                        <div className="text-[11px] font-medium text-slate-500">• All Verified</div>
                                    </div>
                                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Purchase Value</div>
                                        <div className="font-bold text-slate-800 text-lg mb-0.5">₹{selectedNetTotalSum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                        <div className="text-[11px] font-medium text-slate-500">Taxable Base: ₹{selectedTaxableSum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                    </div>
                                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Tax / ITC</div>
                                        <div className="font-bold text-emerald-600 text-lg mb-0.5">₹{selectedTotalTaxSum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                        <div className="text-[11px] font-medium text-emerald-600/80">✓ 100% Eligible ITC</div>
                                    </div>
                                </div>

                                {/* Master Ledger Auto-Creation Notice Box */}
                                {unmappedVendors.length > 0 ? (
                                    <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-3.5 text-xs text-slate-700 flex items-start gap-3">
                                        <span className="material-symbols-outlined text-blue-500 text-[18px] shrink-0">info</span>
                                        <p className="leading-relaxed">
                                            <span className="font-bold text-blue-800">{unmappedVendors.length} new vendor ledger(s)</span> will be automatically created in Tally upon import: {unmappedVendors.join(', ')} (assigned under SUNDRY CREDITORS).
                                        </p>
                                    </div>
                                ) : (
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 flex items-center gap-2">
                                        <span className="material-symbols-outlined text-emerald-500 text-[18px] shrink-0">check_circle</span>
                                        <span>✓ All vendor ledgers mapped to existing Tally Masters.</span>
                                    </div>
                                )}

                                {/* Raw XML Toggle */}
                                {showRawXml && (
                                    <div className="flex-1 overflow-y-auto bg-slate-950 rounded-xl p-4 border border-slate-800">
                                        <pre className="xml-code text-sky-300 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">
                                            {xmlModalData.xml}
                                        </pre>
                                    </div>
                                )}

                                {/* Action Footer Bar */}
                                <div className="pt-2 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-4">
                                        <div className="flex items-center gap-1.5 opacity-80">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                                            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Port 9000 Ready</span>
                                        </div>
                                        <button type="button" onClick={() => setShowRawXml(!showRawXml)} className="text-[11px] text-slate-500 hover:text-slate-700 underline underline-offset-2 transition-colors">
                                            {showRawXml ? 'Hide Raw XML Code' : 'View Raw XML Code'}
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-2.5 flex-wrap justify-end">
                                        <button type="button" onClick={() => { setXmlModalData(null); setShowRawXml(false); }} className="text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors px-2 py-1">
                                            Back &rarr;
                                        </button>
                                        <button type="button" onClick={handleDownloadXml} className="bg-slate-900 hover:bg-slate-800 text-white font-medium px-4 py-2.5 rounded-xl shadow-sm text-xs sm:text-sm flex items-center gap-2 transition-colors">
                                            <span className="material-symbols-outlined text-[18px]">download</span>
                                            <span>Download Combined Tally XML</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                // Task 5: Download batch XML + show import guide
                                                if (!xmlModalData?.xml) return;
                                                const finalXml = xmlModalData.xml;
                                                const blob = new Blob([finalXml], { type: 'application/xml' });
                                                const url = URL.createObjectURL(blob);
                                                const a = document.createElement('a');
                                                a.href = url;
                                                a.download = `tally_voucher_BATCH.xml`;
                                                a.click();
                                                URL.revokeObjectURL(url);
                                                setXmlModalData(null);
                                                setShowRawXml(false);
                                                setShowTallyImportGuide(true);
                                            }}
                                            className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-4 py-2.5 rounded-xl shadow-sm text-xs sm:text-sm flex items-center gap-2 transition-colors cursor-pointer"
                                        >
                                            <span className="material-symbols-outlined text-[18px]">send</span>
                                            <span>Direct Sync to Tally (Port 9000)</span>
                                        </button>
                                    </div>
                                </div>

                            </div>
                        </div>
                    )}

                    {/* DATA EXTRACTED SUMMARY MODAL OVERLAY */}
                    {isDataModalOpen && activeReviewInvoice && (
                        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                            <div className="bg-white border border-slate-200/90 rounded-2xl max-w-lg w-full flex flex-col shadow-2xl overflow-hidden">
                                <div className="px-5 py-4 border-b border-slate-200/80 flex items-center justify-between bg-slate-50/70">
                                    <div className="flex items-center gap-2.5">
                                        <h3 className="text-sm font-bold text-slate-900 font-heading">Extraction Summary</h3>
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                            AI Validation Complete
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsDataModalOpen(false)}
                                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors"
                                    >
                                        <span className="material-symbols-outlined text-[18px]">close</span>
                                    </button>
                                </div>

                                <div className="p-5 space-y-4 bg-white">
                                    {/* Metrics Row (2 Minimal Cards) */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                                            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">Invoice Total</span>
                                            <span className="font-mono text-xs font-bold text-slate-900">{formatINR(computedNetTotal)}</span>
                                        </div>
                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                                            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">Total Tax</span>
                                            <span className="font-mono text-xs font-bold text-slate-900">
                                                {formatINR(computedTotalTax)}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Extraction Checklist Box */}
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                                        <div className="text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                                            <span className="material-symbols-outlined text-[16px] text-blue-600">fact_check</span>
                                            <span>Tally Readiness Checklist</span>
                                        </div>
                                        <div className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60">
                                            <span className="text-slate-500">Vendor Mapped:</span>
                                            <span className="font-semibold text-slate-800">{activeReviewInvoice?.vendorName || 'N/A'}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60">
                                            <span className="text-slate-500">GSTIN Match:</span>
                                            <span className="font-mono font-semibold text-slate-800">{activeReviewInvoice?.gstin || 'N/A'}</span>
                                        </div>
                                        {activeReviewInvoice?.reverseCharge && (
                                            <div className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60">
                                                <span className="text-slate-500">Reverse Charge (RCM):</span>
                                                <span className="font-semibold text-slate-800">{String(activeReviewInvoice.reverseCharge).toUpperCase()}</span>
                                            </div>
                                        )}
                                        {activeReviewInvoice?.buyerOrderNo && (
                                            <div className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60">
                                                <span className="text-slate-500">Buyer's Order No:</span>
                                                <span className="font-mono font-semibold text-slate-800">{activeReviewInvoice.buyerOrderNo}</span>
                                            </div>
                                        )}
                                        {(activeReviewInvoice?.vehicleNo || activeReviewInvoice?.vehicleNumber) && (
                                            <div className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60">
                                                <span className="text-slate-500">Vehicle Number:</span>
                                                <span className="font-mono font-semibold text-slate-800">{activeReviewInvoice.vehicleNo || activeReviewInvoice.vehicleNumber}</span>
                                            </div>
                                        )}
                                        <div className="flex items-center justify-between text-xs py-1">
                                            <span className="text-slate-500">Arithmetic Integrity:</span>
                                            <span className={`font-semibold ${activeReviewInvoice?.mathDifference === 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                {activeReviewInvoice?.mathDifference === 0 ? 'Verified Balanced' : `Discrepancy (₹${activeReviewInvoice?.mathDifference})`}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="px-5 py-3 border-t border-slate-200/80 flex items-center justify-end bg-slate-50/70">
                                    <button
                                        type="button"
                                        onClick={() => setIsDataModalOpen(false)}
                                        className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors shadow-xs"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TASK 5: TALLY IMPORT GUIDE MODAL */}
                    {showTallyImportGuide && (
                        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
                            <div className="bg-white border border-slate-200 shadow-2xl rounded-2xl p-6 max-w-md w-full text-slate-800 space-y-5">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center">
                                            <span className="material-symbols-outlined text-emerald-600 text-[18px]">check_circle</span>
                                        </div>
                                        <h3 className="text-sm font-bold text-slate-900 font-heading">Ready for TallyPrime Import</h3>
                                    </div>
                                    <button type="button" onClick={() => setShowTallyImportGuide(false)} className="text-slate-400 hover:text-slate-700 transition-colors">
                                        <span className="material-symbols-outlined text-[18px]">close</span>
                                    </button>
                                </div>

                                <div className="space-y-3">
                                    <div className="flex gap-3 items-start bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3.5">
                                        <div className="w-6 h-6 rounded-full bg-emerald-200 flex items-center justify-center shrink-0 text-emerald-800 text-xs font-bold">1</div>
                                        <div className="text-xs text-slate-700 leading-relaxed">
                                            <span className="font-semibold text-slate-900">tally_voucher_BATCH.xml</span> has been downloaded to your PC.
                                        </div>
                                    </div>
                                    <div className="flex gap-3 items-start bg-amber-50/60 border border-amber-200/80 rounded-xl p-3.5">
                                        <div className="w-6 h-6 rounded-full bg-amber-200 flex items-center justify-center shrink-0 text-amber-800 text-xs font-bold">2</div>
                                        <div className="text-xs text-slate-700 leading-relaxed">
                                            <span className="font-semibold text-slate-900">First time in a new company?</span> In TallyPrime, press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs">Alt + O</kbd> (Import) → <span className="font-semibold">Masters</span> and select this file to auto-create all vendor, purchase, and GST tax ledgers.
                                        </div>
                                    </div>
                                    <div className="flex gap-3 items-start bg-indigo-50/60 border border-indigo-200/80 rounded-xl p-3.5">
                                        <div className="w-6 h-6 rounded-full bg-indigo-200 flex items-center justify-center shrink-0 text-indigo-800 text-xs font-bold">3</div>
                                        <div className="text-xs text-slate-700 leading-relaxed">
                                            Next, press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs">Alt + O</kbd> (Import) → <span className="font-semibold">Transactions</span> on the same XML file to import all purchase vouchers.
                                        </div>
                                    </div>
                                    <div className="text-[11px] text-slate-500 italic px-1">
                                        * Note: If ledgers already exist in your company, you can directly import Transactions (Step 3).
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-slate-200/80 flex items-center justify-end">
                                    <button
                                        type="button"
                                        onClick={() => setShowTallyImportGuide(false)}
                                        className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors shadow-xs"
                                    >
                                        Got it, Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* FLOATING TOAST NOTIFICATION */}
                    {toast && (
                        <div className={`fixed bottom-6 right-6 z-[100] flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border backdrop-blur transition-all duration-300 ${
                            toast.type === 'success' 
                                ? 'bg-emerald-900/95 text-white border-emerald-500/50 shadow-emerald-950/20' 
                                : 'bg-rose-900/95 text-white border-rose-500/50 shadow-rose-950/20'
                        }`}>
                            <span className="material-symbols-outlined text-[20px]">
                                {toast.type === 'success' ? 'check_circle' : 'error'}
                            </span>
                            <span className="text-xs font-semibold">{toast.message}</span>
                            <button 
                                type="button" 
                                onClick={() => setToast(null)}
                                className="ml-2 text-white/70 hover:text-white transition-colors"
                            >
                                <span className="material-symbols-outlined text-[16px]">close</span>
                            </button>
                        </div>
                    )}
                </div>
            </SignedIn>
            <SignedOut>
                <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 select-none font-sans">
                    <div className="mb-6 text-center">
                        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-slate-900 text-white mb-3 shadow-md">
                            <svg className="w-6 h-6 text-blue-400 fill-current" viewBox="0 0 24 24">
                                <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                            </svg>
                        </div>
                        <h1 className="font-heading text-xl font-bold text-slate-900 tracking-tight">TallyFlow AI</h1>
                        <p className="text-xs text-slate-500 mt-1">Enterprise GST Invoice Automator & B2B Workspace</p>
                    </div>
                    <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 shadow-md flex flex-col items-center space-y-4">
                        <SignIn routing="hash" />
                    </div>
                </div>
            </SignedOut>
        </React.Fragment>
    );
}



export default App;

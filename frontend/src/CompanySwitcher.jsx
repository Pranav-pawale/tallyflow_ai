import React, { useState, useEffect, useRef } from 'react';

const COMPANIES_STORAGE_KEY = 'tallyflow_companies';
const ACTIVE_COMPANY_STORAGE_KEY = 'tallyflow_active_company';
const LEGACY_COMPANY_STORAGE_KEY = 'tallyflow_company_name';

function loadInitialCompanyState() {
    let companies = [];
    let activeCompany = '';

    try {
        const rawCompanies = localStorage.getItem(COMPANIES_STORAGE_KEY);
        if (rawCompanies) {
            const parsed = JSON.parse(rawCompanies);
            if (Array.isArray(parsed)) {
                companies = parsed
                    .map((item) => (typeof item === 'string' ? item.trim() : ''))
                    .filter(Boolean);
            }
        }

        const savedActive = localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY);
        if (savedActive && typeof savedActive === 'string') {
            activeCompany = savedActive.trim();
        }

        // Migrate any legacy single company value saved under tallyflow_company_name
        const legacyName = (localStorage.getItem(LEGACY_COMPANY_STORAGE_KEY) || '').trim();
        if (legacyName) {
            const existing = companies.find((c) => c.toLowerCase() === legacyName.toLowerCase());
            if (!existing) {
                companies = [...companies, legacyName];
            }
            if (!activeCompany) {
                activeCompany = existing || legacyName;
            }
            localStorage.setItem(COMPANIES_STORAGE_KEY, JSON.stringify(companies));
            localStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, activeCompany);
            localStorage.removeItem(LEGACY_COMPANY_STORAGE_KEY);
        }
    } catch {
        // Ignore localStorage access/parse errors
    }

    return { companies, activeCompany };
}

/**
 * Multi-Company Dropdown Switcher for the TallyFlow AI header.
 * Persists saved companies and the active selection in localStorage.
 */
export default function CompanySwitcher() {
    const [initialState] = useState(loadInitialCompanyState);
    const [companies, setCompanies] = useState(initialState.companies);
    const [activeCompany, setActiveCompany] = useState(initialState.activeCompany);
    const [newCompany, setNewCompany] = useState('');
    const [isOpen, setIsOpen] = useState(false);

    const containerRef = useRef(null);

    useEffect(() => {
        try {
            localStorage.setItem(COMPANIES_STORAGE_KEY, JSON.stringify(companies));
        } catch {
            // Ignore localStorage write errors
        }
    }, [companies]);

    useEffect(() => {
        try {
            localStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, activeCompany);
        } catch {
            // Ignore localStorage write errors
        }
    }, [activeCompany]);

    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (event) => {
            if (containerRef.current && !containerRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };

        const handleEscape = (event) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen]);

    const handleSelectCompany = (company) => {
        setActiveCompany(company);
        setIsOpen(false);
    };

    const handleDeleteCompany = (companyToDelete, event) => {
        event.stopPropagation();
        setCompanies((prev) => prev.filter((c) => c !== companyToDelete));
        if (activeCompany === companyToDelete) {
            setActiveCompany('');
        }
    };

    const handleAddCompany = (event) => {
        event.preventDefault();
        const trimmed = newCompany.trim();
        if (!trimmed) return;

        const existing = companies.find((c) => c.toLowerCase() === trimmed.toLowerCase());
        const targetCompany = existing || trimmed;

        if (!existing) {
            setCompanies((prev) => [...prev, trimmed]);
        }

        setActiveCompany(targetCompany);
        setNewCompany('');
        setIsOpen(false);
    };

    return (
        <div className="relative" ref={containerRef}>
            {/* Header Trigger Pill */}
            <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                onClick={() => setIsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg px-2.5 py-1 shadow-2xs transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-slate-300"
            >
                <span className="material-symbols-outlined text-[15px] text-slate-400 shrink-0">domain</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 hidden sm:inline shrink-0">
                    ACTIVE TALLY COMPANY
                </span>
                <span
                    className={`text-xs max-w-[160px] truncate ${
                        activeCompany ? 'font-semibold text-slate-800' : 'font-medium text-slate-400'
                    }`}
                >
                    {activeCompany || 'Select / Add Company'}
                </span>
                <span
                    className={`material-symbols-outlined text-[15px] text-slate-400 transition-transform duration-150 shrink-0 ${
                        isOpen ? 'rotate-180' : ''
                    }`}
                >
                    expand_more
                </span>
            </button>

            {/* Dropdown Menu */}
            {isOpen && (
                <div className="absolute right-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden font-sans text-xs">
                    <div className="px-3 py-2 text-[10px] font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-100 bg-slate-50/70">
                        Client Companies ({companies.length})
                    </div>

                    {/* Saved Companies List */}
                    <div className="max-h-56 overflow-y-auto py-1" role="listbox" aria-label="Saved Tally Companies">
                        {companies.length === 0 ? (
                            <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                                No saved companies yet. Add one below.
                            </div>
                        ) : (
                            companies.map((company) => {
                                const isActive = activeCompany === company;
                                return (
                                    <div
                                        key={company}
                                        role="option"
                                        aria-selected={isActive}
                                        onClick={() => handleSelectCompany(company)}
                                        className={`group w-full px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                            isActive
                                                ? 'bg-blue-50/70 text-blue-700 font-semibold'
                                                : 'text-slate-700 hover:bg-slate-50'
                                        }`}
                                    >
                                        <span className="truncate flex-1">{company}</span>
                                        <div className="flex items-center gap-1 shrink-0">
                                            {isActive && (
                                                <span className="material-symbols-outlined text-[15px] text-blue-600">
                                                    check
                                                </span>
                                            )}
                                            <button
                                                type="button"
                                                aria-label={`Delete ${company}`}
                                                title={`Remove ${company}`}
                                                onClick={(e) => handleDeleteCompany(company, e)}
                                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
                                            >
                                                <span className="text-sm leading-none font-semibold">&times;</span>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Add New Company Row */}
                    <form
                        onSubmit={handleAddCompany}
                        className="border-t border-slate-100 p-2 bg-slate-50/50 flex items-center gap-1.5"
                    >
                        <input
                            type="text"
                            value={newCompany}
                            onChange={(e) => setNewCompany(e.target.value)}
                            placeholder="Add company name..."
                            aria-label="Add company name"
                            className="flex-1 min-w-0 h-7 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                        />
                        <button
                            type="submit"
                            disabled={!newCompany.trim()}
                            className="h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                        >
                            Add
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
}

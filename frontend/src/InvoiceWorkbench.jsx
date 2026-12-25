import React, { useState, useRef, useEffect, useCallback } from 'react';

/**
 * Propagates updated invoice into dashboard state.
 */
export const handleUpdateInvoice = (setInvoices) => (updatedInvoice) => {
    setInvoices(prev => prev.map(inv => inv.id === updatedInvoice.id ? updatedInvoice : inv));
};

/**
 * Deletes selected invoices from the backend SQLite database and updates local React state upon success.
 */
export const deleteSelectedInvoices = async (selectedInvoices, setInvoices, setSelectedInvoices, getToken) => {
    if (!selectedInvoices || selectedInvoices.length === 0) return;
    try {
        const headers = { 'Content-Type': 'application/json' };
        if (getToken) {
            const token = await getToken();
            if (token) headers['Authorization'] = `Bearer ${token}`;
        }
        const response = await fetch('/api/invoices', {
            method: 'DELETE',
            headers,
            body: JSON.stringify({ ids: selectedInvoices })
        });
        const result = await response.json();
        if (result.success) {
            // Only update React state if DB deletion was successful
            setInvoices(prev => prev.filter(inv => !selectedInvoices.includes(inv.id)));
            if (setSelectedInvoices) {
                setSelectedInvoices([]);
            }
        } else {
            console.error("Deletion failed:", result.error);
        }
        return result;
    } catch (err) {
        console.error("Error calling delete endpoint:", err);
    }
};

/**
 * Formats byte size into human-readable format.
 */
const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

/**
 * Non-destructive canvas-based image rotation function.
 * Always draws from the original unrotated File/Blob,
 * applies the cumulative rotation angle (0°, 90°, 180°, 270°),
 * and exports back a fresh File object.
 *
 * @param {File|Blob} originalFile - The pristine, unrotated File or Blob
 * @param {number} angle - Cumulative rotation in degrees (0, 90, 180, 270)
 * @returns {Promise<File>} Newly rotated File object
 */
export const rotateImageCanvas = (originalFile, angle) => {
    return new Promise((resolve, reject) => {
        const normalizedAngle = ((angle % 360) + 360) % 360;

        // If returned to 0°, return original file directly with zero loss/re-encoding
        if (normalizedAngle === 0) {
            resolve(originalFile);
            return;
        }

        const img = new Image();
        const objectUrl = URL.createObjectURL(originalFile);

        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                const width = img.naturalWidth || img.width;
                const height = img.naturalHeight || img.height;

                // 90° and 270° swap width and height
                if (normalizedAngle === 90 || normalizedAngle === 270) {
                    canvas.width = height;
                    canvas.height = width;
                } else {
                    canvas.width = width;
                    canvas.height = height;
                }

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    URL.revokeObjectURL(objectUrl);
                    reject(new Error('Canvas 2D context unavailable'));
                    return;
                }

                // Translate to center of canvas and apply cumulative rotation
                ctx.translate(canvas.width / 2, canvas.height / 2);
                ctx.rotate((normalizedAngle * Math.PI) / 180);
                ctx.drawImage(img, -width / 2, -height / 2);

                const mimeType = originalFile.type || 'image/jpeg';
                canvas.toBlob(
                    (blob) => {
                        URL.revokeObjectURL(objectUrl);
                        if (!blob) {
                            reject(new Error('Canvas toBlob failed to produce image blob'));
                            return;
                        }

                        // Create updated File object preserving the original name and type
                        const rotatedFile = new File([blob], originalFile.name, {
                            type: mimeType,
                            lastModified: Date.now()
                        });

                        resolve(rotatedFile);
                    },
                    mimeType,
                    0.95
                );
            } catch (err) {
                URL.revokeObjectURL(objectUrl);
                reject(err);
            }
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error(`Failed to load image '${originalFile.name}' for rotation`));
        };

        img.src = objectUrl;
    });
};

/**
 * Backward-compatible wrapper for single 90° rotation.
 */
export const rotateImageBy90Degrees = async (file, currentPreviewUrl) => {
    const rotatedFile = await rotateImageCanvas(file, 90);
    const newPreviewUrl = URL.createObjectURL(rotatedFile);
    return { rotatedFile, newPreviewUrl };
};

/**
 * InvoiceWorkbench / UploadArea Component
 * Multi-file upload component with non-destructive cumulative 90° canvas image rotation.
 */
export default function InvoiceWorkbench({
    onUpload,
    isUploading = false,
    fileInputRef: externalFileInputRef,
    disabled = false,
    onDisabledClick
}) {
    // 1. Core multi-file state tracking
    const [selectedFiles, setSelectedFiles] = useState([]);
    const [originalFiles, setOriginalFiles] = useState([]);
    const [originalPreviewUrls, setOriginalPreviewUrls] = useState([]);
    const [previewUrls, setPreviewUrls] = useState([]);

    // 2. Per-file rotation angles state: { [fileIndex]: angleInDegrees }
    const [rotations, setRotations] = useState({});
    const [isRotating, setIsRotating] = useState({});

    // Drag-and-drop state
    const [isDragOver, setIsDragOver] = useState(false);
    const internalFileInputRef = useRef(null);
    const fileInputRef = externalFileInputRef || internalFileInputRef;

    // Track active object URLs for safe unmount cleanup without premature mid-session revokes
    const activeUrlsRef = useRef(new Set());

    const createTrackedUrl = useCallback((blobOrFile) => {
        if (!blobOrFile) return null;
        const url = URL.createObjectURL(blobOrFile);
        activeUrlsRef.current.add(url);
        return url;
    }, []);

    const revokeTrackedUrl = useCallback((url) => {
        if (url && typeof url === 'string' && activeUrlsRef.current.has(url)) {
            URL.revokeObjectURL(url);
            activeUrlsRef.current.delete(url);
        }
    }, []);

    // Cleanup all object URLs ONLY on component unmount
    useEffect(() => {
        return () => {
            activeUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
            activeUrlsRef.current.clear();
        };
    }, []);

    // Add new files to staging
    const addFiles = useCallback((files) => {
        if (!files || files.length === 0) return;

        const incomingList = Array.from(files);
        const newOrigUrls = [];
        const newPrevUrls = [];

        incomingList.forEach(file => {
            const isPdf = (file.type && file.type.includes('pdf')) || file.name.toLowerCase().endsWith('.pdf');
            const url = !isPdf ? createTrackedUrl(file) : null;
            newOrigUrls.push(url);
            newPrevUrls.push(url);
        });

        setSelectedFiles(prev => [...prev, ...incomingList]);
        setOriginalFiles(prev => [...prev, ...incomingList]);
        setOriginalPreviewUrls(prev => [...prev, ...newOrigUrls]);
        setPreviewUrls(prev => [...prev, ...newPrevUrls]);
    }, [createTrackedUrl]);

    /**
     * Non-destructive per-file cumulative rotation handler.
     * Computes (currentAngle + 90) % 360, draws from pristine original file onto canvas,
     * and updates selectedFiles[index] with the freshly generated File object.
     */
    const handleRotate = async (index) => {
        if (isRotating[index] || isUploading || disabled) return;

        const originalFile = originalFiles[index];
        if (!originalFile) return;

        const isPdf = (originalFile.type && originalFile.type.includes('pdf')) || originalFile.name.toLowerCase().endsWith('.pdf');
        if (isPdf) return;

        // 1. Calculate cumulative rotation angle
        const currentAngle = rotations[index] || 0;
        const newAngle = (currentAngle + 90) % 360;

        setIsRotating(prev => ({ ...prev, [index]: true }));

        try {
            // 2. Non-destructive rotation drawn from the original unrotated file
            const rotatedFile = await rotateImageCanvas(originalFile, newAngle);

            // 3. Update rotation state for this specific file index
            setRotations(prev => ({
                ...prev,
                [index]: newAngle
            }));

            // 4. Update the specific file in selectedFiles array state, preserving all other files
            setSelectedFiles(prevFiles => {
                const nextFiles = [...prevFiles];
                nextFiles[index] = rotatedFile;
                return nextFiles;
            });

            // 5. Update preview URL for the card thumbnail
            setPreviewUrls(prevUrls => {
                const nextUrls = [...prevUrls];
                const oldUrl = nextUrls[index];
                const origUrl = originalPreviewUrls[index];

                // Revoke old rotated preview URL if it differs from the original
                if (oldUrl && oldUrl !== origUrl) {
                    revokeTrackedUrl(oldUrl);
                }

                // If rotated back to 0°, reuse the pristine original preview URL
                nextUrls[index] = newAngle === 0 ? origUrl : createTrackedUrl(rotatedFile);
                return nextUrls;
            });
        } catch (err) {
            console.error(`Failed to rotate file at index ${index}:`, err);
        } finally {
            setIsRotating(prev => ({ ...prev, [index]: false }));
        }
    };

    // Remove single file and adjust indexed states
    const handleRemove = (indexToRemove) => {
        const previewUrl = previewUrls[indexToRemove];
        const origUrl = originalPreviewUrls[indexToRemove];

        if (previewUrl && previewUrl !== origUrl) {
            revokeTrackedUrl(previewUrl);
        }
        if (origUrl) {
            revokeTrackedUrl(origUrl);
        }

        setSelectedFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));
        setOriginalFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));
        setOriginalPreviewUrls(prev => prev.filter((_, idx) => idx !== indexToRemove));
        setPreviewUrls(prev => prev.filter((_, idx) => idx !== indexToRemove));

        // Re-index rotations for subsequent items
        setRotations(prev => {
            const next = {};
            Object.keys(prev).forEach(key => {
                const k = Number(key);
                if (k < indexToRemove) {
                    next[k] = prev[k];
                } else if (k > indexToRemove) {
                    next[k - 1] = prev[k];
                }
            });
            return next;
        });

        setIsRotating(prev => {
            const next = {};
            Object.keys(prev).forEach(key => {
                const k = Number(key);
                if (k < indexToRemove) {
                    next[k] = prev[k];
                } else if (k > indexToRemove) {
                    next[k - 1] = prev[k];
                }
            });
            return next;
        });
    };

    // Clear all files
    const handleClearAll = () => {
        activeUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
        activeUrlsRef.current.clear();

        setSelectedFiles([]);
        setOriginalFiles([]);
        setOriginalPreviewUrls([]);
        setPreviewUrls([]);
        setRotations({});
        setIsRotating({});

        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    // Trigger upload with the rotated File objects
    const handleSubmitUpload = () => {
        if (isUploading) return;
        if (disabled) {
            if (onDisabledClick) onDisabledClick();
            return;
        }
        if (selectedFiles.length === 0) return;
        if (onUpload) {
            onUpload(selectedFiles);
        }
        handleClearAll();
    };

    // Drag and Drop handlers
    const onDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isUploading && !disabled) {
            setIsDragOver(true);
        }
    };

    const onDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
    };

    const onDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (isUploading) return;
        if (disabled) {
            if (onDisabledClick) onDisabledClick();
            return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            addFiles(e.dataTransfer.files);
        }
    };

    return (
        <section aria-label="Invoice Ingestion Area" className="w-full">
            {/* Hidden native file input */}
            <input
                type="file"
                ref={fileInputRef}
                onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                }}
                multiple
                disabled={isUploading || disabled}
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                className="sr-only"
            />

            {selectedFiles.length === 0 ? (
                /* Empty Dropzone State */
                <div
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                    onClick={() => {
                        if (isUploading) return;
                        if (disabled) {
                            if (onDisabledClick) onDisabledClick();
                            return;
                        }
                        if (fileInputRef.current) fileInputRef.current.click();
                    }}
                    className={`group relative border border-dashed ${isDragOver ? 'border-blue-500 bg-blue-50/50' : 'border-slate-300 hover:border-slate-400 bg-white'} ${isUploading ? 'opacity-85 pointer-events-none' : ''} transition-all py-6 px-6 text-center rounded-xl shadow-2xs cursor-pointer flex flex-col items-center justify-center`}
                >
                    <div className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-colors mb-2 ${isUploading ? 'bg-blue-50 border-blue-200 text-blue-600' : 'bg-slate-100 border-slate-200/80 text-slate-500 group-hover:text-slate-800 group-hover:bg-slate-200/60'}`}>
                        {isUploading ? (
                            <span className="material-symbols-outlined text-[22px] animate-spin">sync</span>
                        ) : (
                            <span className="material-symbols-outlined text-[22px]">cloud_upload</span>
                        )}
                    </div>
                    <h2 className="text-xs font-semibold text-slate-800 tracking-tight">
                        {isUploading ? 'Uploading & analyzing invoices with Gemini AI...' : 'Drag and drop invoice PDFs or images here (PNG, JPG, PDF up to 200MB)'}
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                        WhatsApp photos can be previewed and manually rotated before AI extraction.
                    </p>
                    <div className="mt-3.5 flex items-center justify-center gap-3">
                        <button
                            type="button"
                            disabled={isUploading}
                            onClick={(e) => {
                                e.stopPropagation();
                                if (isUploading) return;
                                if (disabled) {
                                    if (onDisabledClick) onDisabledClick();
                                    return;
                                }
                                if (fileInputRef.current) fileInputRef.current.click();
                            }}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 shadow-xs transition-colors ${isUploading ? 'bg-slate-400 text-white cursor-not-allowed' : 'bg-slate-900 text-white hover:bg-slate-800'}`}
                        >
                            {isUploading ? (
                                <>
                                    <span className="material-symbols-outlined text-[15px] animate-spin">sync</span>
                                    <span>Extracting Invoices...</span>
                                </>
                            ) : (
                                <>
                                    <span className="material-symbols-outlined text-[15px]">folder_open</span>
                                    <span>Browse Invoice Files</span>
                                </>
                            )}
                        </button>
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200/70">
                            <span className="material-symbols-outlined text-[13px] text-slate-400">keyboard</span>
                            <span>Press</span>
                            <kbd className="px-1 py-0.2 rounded bg-white border border-slate-200 font-mono text-[10px] font-semibold text-slate-600 shadow-2xs">Ctrl+U</kbd>
                        </div>
                    </div>
                </div>
            ) : (
                /* Staging & Image Rotation Workbench */
                <div
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                    className={`bg-white border ${isDragOver ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-300'} rounded-xl shadow-xs overflow-hidden transition-all`}
                >
                    {/* Header Bar */}
                    <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-[18px] text-blue-600">collections</span>
                            <h3 className="text-xs font-semibold text-slate-900">
                                Staged Invoices ({selectedFiles.length})
                            </h3>
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                Pre-upload Preview
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={isUploading}
                                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md inline-flex items-center gap-1 shadow-2xs transition-colors"
                            >
                                <span className="material-symbols-outlined text-[14px]">add</span>
                                <span>Add More</span>
                            </button>
                            <button
                                type="button"
                                disabled={isUploading}
                                onClick={handleClearAll}
                                className="px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-rose-600 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-md inline-flex items-center gap-1 shadow-2xs transition-colors"
                            >
                                <span className="material-symbols-outlined text-[14px]">delete</span>
                                <span>Clear All</span>
                            </button>
                        </div>
                    </div>

                    {/* Thumbnail Cards Grid */}
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 max-h-[420px] overflow-y-auto">
                        {selectedFiles.map((file, index) => {
                            const isPdf = (file.type && file.type.includes('pdf')) || file.name.toLowerCase().endsWith('.pdf');
                            const isImage = !isPdf;
                            const currentAngle = rotations[index] || 0;
                            const rotating = !!isRotating[index];
                            const previewSrc = previewUrls[index] || originalPreviewUrls[index];
                            const fileExtension = file.name.split('.').pop()?.toUpperCase() || (isImage ? 'IMG' : 'PDF');

                            return (
                                <div
                                    key={`file_${index}_${file.name}`}
                                    className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 flex flex-col justify-between hover:border-slate-300 transition-all shadow-2xs"
                                >
                                    {/* Card Header */}
                                    <div className="flex items-center justify-between gap-1 mb-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${isImage ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                                {fileExtension}
                                            </span>
                                            {currentAngle > 0 && (
                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                                                    {currentAngle}°
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            disabled={isUploading}
                                            onClick={() => handleRemove(index)}
                                            className="text-slate-400 hover:text-rose-600 transition-colors p-0.5 rounded hover:bg-white"
                                            title="Remove file"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">close</span>
                                        </button>
                                    </div>

                                    {/* Thumbnail Preview */}
                                    <div className="w-full h-36 bg-white rounded-md border border-slate-200/80 overflow-hidden flex items-center justify-center p-1 relative">
                                        {isImage && previewSrc ? (
                                            <img
                                                src={previewSrc}
                                                alt={file.name}
                                                loading="lazy"
                                                className="max-w-full max-h-full object-contain select-none"
                                            />
                                        ) : (
                                            <div className="flex flex-col items-center justify-center text-rose-500 gap-1">
                                                <span className="material-symbols-outlined text-[36px]">picture_as_pdf</span>
                                                <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">PDF File</span>
                                            </div>
                                        )}

                                        {rotating && (
                                            <div className="absolute inset-0 bg-white/70 backdrop-blur-2xs flex items-center justify-center">
                                                <span className="material-symbols-outlined text-[20px] text-blue-600 animate-spin">sync</span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Metadata & Action */}
                                    <div className="mt-2">
                                        <p className="text-xs font-medium text-slate-800 truncate" title={file.name}>
                                            {file.name}
                                        </p>
                                        <p className="text-[11px] text-slate-400">
                                            {formatFileSize(file.size)}
                                        </p>

                                        {isImage ? (
                                            <button
                                                type="button"
                                                disabled={rotating || isUploading}
                                                onClick={() => handleRotate(index)}
                                                className="w-full mt-2 py-1.5 px-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-md border border-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors shadow-2xs disabled:opacity-50"
                                                title="Rotate 90 degrees clockwise"
                                            >
                                                <span className={`material-symbols-outlined text-[15px] text-blue-600 ${rotating ? 'animate-spin' : ''}`}>
                                                    rotate_right
                                                </span>
                                                <span>Rotate 90°</span>
                                            </button>
                                        ) : (
                                            <div className="w-full mt-2 py-1.5 px-2 bg-slate-100 text-slate-500 text-[11px] font-medium rounded-md text-center border border-slate-200/60">
                                                Upright Document
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Action Bar / Submission */}
                    <div className="px-4 py-3 bg-white border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="material-symbols-outlined text-[16px] text-emerald-600">verified</span>
                            <span>Verify orientation above. Images will be sent upright to Gemini AI for optimal OCR accuracy.</span>
                        </div>
                        <button
                            type="button"
                            disabled={isUploading}
                            onClick={handleSubmitUpload}
                            className={`w-full sm:w-auto px-5 py-2 text-xs font-semibold rounded-lg shadow-xs inline-flex items-center justify-center gap-2 transition-colors ${isUploading ? 'bg-slate-400 text-white cursor-not-allowed' : 'bg-slate-900 text-white hover:bg-slate-800'}`}
                        >
                            {isUploading ? (
                                <>
                                    <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                                    <span>Uploading & Extracting Invoices...</span>
                                </>
                            ) : (
                                <>
                                    <span className="material-symbols-outlined text-[16px]">cloud_upload</span>
                                    <span>Upload & Process ({selectedFiles.length})</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}

// Named alias export for convenience
export { InvoiceWorkbench as UploadArea };

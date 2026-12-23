import React, { useState, useMemo, useRef, useEffect } from 'react';
import type { Company } from '../types';

type SearchBarProps = {
    companies: Company[];
    onSelectCompany: (symbol: string) => void;
};

export const SearchBar: React.FC<SearchBarProps> = ({ companies, onSelectCompany }) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const containerRef = useRef<HTMLDivElement>(null);

    const filteredCompanies = useMemo(() => {
        const trimmed = searchTerm.trim().toLowerCase();
        if (!trimmed) return [];

        const scored: Array<{ company: Company; score: number }> = [];
        for (const c of companies) {
            const sym = c.symbol.toLowerCase();
            const name = c.name.toLowerCase();
            if (sym === trimmed) {
                scored.push({ company: c, score: 0 });
            } else if (sym.startsWith(trimmed)) {
                scored.push({ company: c, score: 1 });
            } else if (sym.includes(trimmed)) {
                scored.push({ company: c, score: 2 });
            } else if (name.includes(trimmed)) {
                scored.push({ company: c, score: 3 });
            }
        }

        scored.sort((a, b) => {
            if (a.score !== b.score) return a.score - b.score;
            return a.company.symbol.localeCompare(b.company.symbol);
        });

        return scored.slice(0, 10).map(item => item.company);
    }, [searchTerm, companies]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
                setHighlightedIndex(-1);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, []);

    const handleSelect = (symbol: string) => {
        onSelectCompany(symbol);
        setSearchTerm('');
        setIsOpen(false);
        setHighlightedIndex(-1);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
            setIsOpen(false);
            setHighlightedIndex(-1);
            return;
        }
        if (filteredCompanies.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIsOpen(true);
            setHighlightedIndex(prev => (prev + 1) % filteredCompanies.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIsOpen(true);
            setHighlightedIndex(prev => (prev <= 0 ? filteredCompanies.length - 1 : prev - 1));
        } else if (e.key === 'Enter' && highlightedIndex >= 0 && highlightedIndex < filteredCompanies.length) {
            e.preventDefault();
            handleSelect(filteredCompanies[highlightedIndex].symbol);
        }
    };

    const showDropdown = isOpen && searchTerm.trim().length > 0;

    return (
        <div className="search-container" ref={containerRef}>
            <div className="search-input-wrap">
                <input
                    type="text"
                    className="search-input"
                    placeholder="Wyszukaj spółkę (symbol lub nazwa)..."
                    value={searchTerm}
                    onFocus={() => setIsOpen(true)}
                    onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setIsOpen(true);
                        setHighlightedIndex(-1);
                    }}
                    onKeyDown={handleKeyDown}
                    aria-label="Wyszukaj spółkę"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                />
                {searchTerm && (
                    <button
                        type="button"
                        className="search-clear-btn"
                        onClick={() => {
                            setSearchTerm('');
                            setIsOpen(false);
                            setHighlightedIndex(-1);
                        }}
                        aria-label="Wyczyść wyszukiwanie"
                    >
                        ×
                    </button>
                )}
            </div>

            {showDropdown && (
                <div className="search-results" role="listbox">
                    {filteredCompanies.length > 0 ? (
                        filteredCompanies.map((c, index) => (
                            <div
                                key={c.symbol}
                                role="option"
                                aria-selected={index === highlightedIndex}
                                className={`search-result-item ${index === highlightedIndex ? 'highlighted' : ''}`}
                                onClick={() => handleSelect(c.symbol)}
                            >
                                <span className="item-symbol">{c.symbol}</span>
                                <span className="item-name">{c.name}</span>
                            </div>
                        ))
                    ) : (
                        <div className="search-no-results">
                            Brak spółek pasujących do „{searchTerm.trim()}”.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

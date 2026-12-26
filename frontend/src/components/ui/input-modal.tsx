'use client';

import React, { useState } from 'react';
import {
  ArrowDownNarrowWide,
  ChevronDown,
  Clock,
  Copy,
  FileImage,
  FileText,
  FolderOpen,
  Globe,
  Headphones,
  Link,
  Play,
  Search,
  Star,
  Upload,
  Video,
  X,
} from 'lucide-react';

export const MODAL_INPUT_CLASS =
  'w-full h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20 focus:border-neutral-900 dark:focus:border-neutral-300 transition';

export const MODAL_SELECT_CLASS =
  'w-full h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20 focus:border-neutral-900 dark:focus:border-neutral-300 transition cursor-pointer';

export const MODAL_SURFACE_CARD_CLASS =
  'p-4 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/50';

interface InputModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function InputModal({
  isOpen,
  onClose,
  title,
  description,
  icon,
  maxWidthClass = 'max-w-xl',
  footer,
  children,
}: InputModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-5 sm:p-7`}
      >
        <div className="flex items-start justify-between mb-6 gap-3">
          <div className="flex gap-3 sm:gap-4 flex-1 min-w-0">
            {icon && (
              <div className="w-11 h-11 sm:w-12 sm:h-12 bg-neutral-800 dark:bg-neutral-800 rounded-2xl flex items-center justify-center flex-shrink-0 text-white">
                {icon}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h2 className="text-base sm:text-lg font-semibold mb-1 text-neutral-900 dark:text-neutral-100">
                {title}
              </h2>
              {description && (
                <p className="text-neutral-600 dark:text-neutral-400 text-sm leading-relaxed font-normal">
                  {description}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 -mt-1 -mr-1 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 flex-shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>{children}</div>

        {footer && (
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 sm:gap-4 mt-7 pt-5 border-t border-neutral-200 dark:border-neutral-800">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface InputModalTabOption<T extends string = string> {
  id: T;
  label: string;
  shortLabel?: string;
  icon?: React.ReactNode;
}

export function InputModalTabs<T extends string>({
  tabs,
  value,
  onChange,
  className = 'mb-6',
}: {
  tabs: InputModalTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`grid w-full rounded-xl p-1 bg-neutral-100 dark:bg-neutral-800 gap-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center justify-center rounded-lg px-3 py-2 font-medium text-xs sm:text-sm transition ${
              active
                ? 'bg-white text-neutral-900 shadow-sm dark:bg-neutral-700 dark:text-neutral-100'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            {tab.icon && <span className="mr-1.5 inline-flex items-center">{tab.icon}</span>}
            {tab.shortLabel ? (
              <>
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </>
            ) : (
              <span>{tab.label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function InputModalField({
  label,
  htmlFor,
  badge,
  rightSlot,
  children,
}: {
  label: string;
  htmlFor?: string;
  badge?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2 gap-2">
        <label htmlFor={htmlFor} className="block text-sm font-medium text-neutral-900 dark:text-neutral-100">
          {label}
        </label>
        {badge ? (
          <span className="bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 px-2 py-0.5 rounded-md text-xs font-medium">
            {badge}
          </span>
        ) : (
          rightSlot
        )}
      </div>
      {children}
    </div>
  );
}

export function InputModalDropzone({
  title = 'Drop your file here',
  subtitle = 'Support for PDF, JPG, PNG, CSV up to 10MB',
  buttonLabel = 'Browse Files',
  onBrowse,
}: {
  title?: string;
  subtitle?: string;
  buttonLabel?: string;
  onBrowse: () => void;
}) {
  return (
    <div className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl p-7 text-center bg-neutral-50 dark:bg-neutral-900/50">
      <div className="w-12 h-12 bg-neutral-200 dark:bg-neutral-800 rounded-full flex items-center justify-center mx-auto mb-3.5">
        <Upload className="w-6 h-6 text-neutral-600 dark:text-neutral-400" />
      </div>
      <h3 className="text-base font-medium mb-1.5 text-neutral-900 dark:text-neutral-100">{title}</h3>
      <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mb-4">{subtitle}</p>
      <button
        type="button"
        onClick={onBrowse}
        className="inline-flex items-center justify-center rounded-xl px-4 h-10 border border-neutral-300 dark:border-neutral-700 bg-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs sm:text-sm font-medium text-neutral-900 dark:text-neutral-100 transition"
      >
        {buttonLabel}
      </button>
    </div>
  );
}

export function InputModalPrimaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 dark:text-neutral-900 text-white rounded-xl px-6 sm:px-8 h-12 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function InputModalSecondaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`rounded-xl px-4 sm:px-6 h-12 border border-neutral-300 dark:border-neutral-700 bg-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800 text-sm font-medium text-neutral-800 dark:text-neutral-200 inline-flex items-center justify-center gap-2 transition disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

interface Project {
  id: string;
  name: string;
  type: 'pdf' | 'url' | 'audio';
  size?: string;
  duration?: string;
  createdAt: string;
  status: 'completed' | 'processing' | 'draft';
}

const mockProjects: Project[] = [
  { id: '1', name: 'Future Thinking Talk.pdf', type: 'pdf', size: '45.4 KB', createdAt: '2 hours ago', status: 'completed' },
  { id: '2', name: 'AI Revolution Article', type: 'url', duration: '12:34', createdAt: '1 day ago', status: 'completed' },
  { id: '3', name: 'Tech Trends 2024', type: 'audio', duration: '8:45', createdAt: '3 days ago', status: 'processing' },
  { id: '4', name: 'Climate Change Report', type: 'pdf', size: '2.1 MB', createdAt: '1 week ago', status: 'draft' },
];

export default function InputModel() {
  const [isOpen, setIsOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'upload' | 'url' | 'existing'>('upload');
  const [urlInput, setUrlInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [guestVoice, setGuestVoice] = useState('morgan');
  const [hostVoice, setHostVoice] = useState('alex');
  const [engine, setEngine] = useState('eleven-v2');
  const [language, setLanguage] = useState('auto');
  const [formatStyle, setFormatStyle] = useState('default');
  const [quality, setQuality] = useState('studio');

  const filteredProjects = mockProjects.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (!isOpen) {
    return (
      <div className="flex items-center justify-center p-6">
        <InputModalPrimaryButton onClick={() => setIsOpen(true)}>
          Open Input Modal
        </InputModalPrimaryButton>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-4 sm:p-6 lg:p-8">
        <div className="flex items-start justify-between mb-6">
          <div className="flex gap-3 sm:gap-4 flex-1">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-neutral-800 dark:bg-neutral-700 rounded-2xl flex items-center justify-center flex-shrink-0">
              <Headphones className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-base sm:text-lg font-semibold mb-2 text-neutral-900 dark:text-neutral-100">
                Create Input Entry
              </h1>
              <p className="text-neutral-600 dark:text-neutral-400 text-sm leading-relaxed font-normal">
                Drop a file, import a link, or select an existing template to populate your workflow.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300 -mt-2 -mr-2 p-2 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <InputModalTabs
          value={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'upload', label: 'Upload File', shortLabel: 'Upload', icon: <Upload className="w-4 h-4" /> },
            { id: 'url', label: 'Import via URL', shortLabel: 'URL', icon: <Link className="w-4 h-4" /> },
            { id: 'existing', label: 'Choose Existing', shortLabel: 'Existing', icon: <FolderOpen className="w-4 h-4" /> },
          ]}
        />

        {activeTab === 'upload' && (
          <div className="mb-6">
            <InputModalDropzone onBrowse={() => {}} />
          </div>
        )}

        {activeTab === 'url' && (
          <div className="space-y-4 mb-6">
            <InputModalField label="Content URL" htmlFor="demo-url-input">
              <input
                id="demo-url-input"
                type="url"
                placeholder="https://example.com/article"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className={MODAL_INPUT_CLASS}
              />
            </InputModalField>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { icon: <Globe className="w-4 h-4" />, label: 'Articles' },
                { icon: <Video className="w-4 h-4" />, label: 'Video' },
                { icon: <FileText className="w-4 h-4" />, label: 'Docs' },
                { icon: <FileImage className="w-4 h-4" />, label: 'Media' },
              ].map((it) => (
                <div
                  key={it.label}
                  className="flex items-center gap-2 p-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/50 text-neutral-600 dark:text-neutral-400"
                >
                  {it.icon}
                  <span className="text-xs">{it.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'existing' && (
          <div className="space-y-4 mb-6">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
              <input
                placeholder="Search items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`${MODAL_INPUT_CLASS} pl-10`}
              />
            </div>
            <div className="max-h-56 overflow-y-auto space-y-2">
              {filteredProjects.map((project) => (
                <div
                  key={project.id}
                  onClick={() => setSelectedProject(project.id)}
                  className={`p-4 rounded-xl border cursor-pointer transition-all ${
                    selectedProject === project.id
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-300 dark:hover:border-neutral-600 bg-white dark:bg-neutral-900/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-neutral-200 dark:bg-neutral-800 rounded-lg flex items-center justify-center">
                      {project.type === 'url' ? (
                        <Globe className="w-4 h-4" />
                      ) : project.type === 'audio' ? (
                        <Headphones className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {project.name}
                        </p>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                          {project.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-neutral-600 dark:text-neutral-400">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {project.createdAt}
                        </span>
                        {project.size && <span>{project.size}</span>}
                        {project.duration && (
                          <span className="flex items-center gap-1">
                            <Play className="w-3 h-3" />
                            {project.duration}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-neutral-500">
                      <span className="p-2"><Copy className="w-3 h-3" /></span>
                      <span className="p-2"><Star className="w-3 h-3" /></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-5">
          <InputModalField label="Format Style" badge="Default">
            <select value={formatStyle} onChange={(e) => setFormatStyle(e.target.value)} className={MODAL_SELECT_CLASS}>
              <option value="default">Standard Mode</option>
              <option value="narrative">Compact Mode</option>
              <option value="discussion">Detailed Mode</option>
            </select>
          </InputModalField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <InputModalField label="Primary Option">
              <select value={hostVoice} onChange={(e) => setHostVoice(e.target.value)} className={MODAL_SELECT_CLASS}>
                <option value="alex">Option A</option>
                <option value="sarah">Option B</option>
              </select>
            </InputModalField>
            <InputModalField label="Secondary Option">
              <select value={guestVoice} onChange={(e) => setGuestVoice(e.target.value)} className={MODAL_SELECT_CLASS}>
                <option value="morgan">Preset 1</option>
                <option value="jordan">Preset 2</option>
              </select>
            </InputModalField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <InputModalField label="Engine" badge="Multilingual">
              <select value={engine} onChange={(e) => setEngine(e.target.value)} className={MODAL_SELECT_CLASS}>
                <option value="eleven-v2">Engine v2</option>
                <option value="openai">Standard</option>
              </select>
            </InputModalField>
            <InputModalField label="Language">
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className={MODAL_SELECT_CLASS}>
                <option value="auto">Auto-detect</option>
                <option value="english">English</option>
              </select>
            </InputModalField>
          </div>
          <InputModalField label="Quality">
            <select value={quality} onChange={(e) => setQuality(e.target.value)} className={MODAL_SELECT_CLASS}>
              <option value="studio">High Precision</option>
              <option value="standard">Standard</option>
            </select>
          </InputModalField>
        </div>

        <div className="flex flex-col sm:flex-row justify-end gap-3 sm:gap-5 mt-8 pt-6 border-t border-neutral-200 dark:border-neutral-800">
          <InputModalSecondaryButton>
            <ArrowDownNarrowWide className="h-4 w-4" />
            <span>Recent</span>
            <ChevronDown className="w-4 h-4" />
          </InputModalSecondaryButton>
          <InputModalPrimaryButton onClick={() => setIsOpen(false)}>Generate</InputModalPrimaryButton>
        </div>
      </div>
    </div>
  );
}

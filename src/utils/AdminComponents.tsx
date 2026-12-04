import { backendUrl } from "./apiBase";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";

export const PageHeader = ({ title, subtitle }: { title: string; subtitle: string }) => {
    return (
        <div className="mb-6">
            <h1 className="text-[20px] font-medium">{title}</h1>
            <p className="mt-1 text-sm text-[#888]">{subtitle}</p>
        </div>
    );
};

export const StatCard = ({ label, value }: { label: string; value: number | string }) => {
    return (
        <div className="rounded-lg bg-[#f5f5f5] p-4">
            <div className="mb-1 text-xs text-[#888]">{label}</div>
            <div className="text-[22px] font-medium">{value}</div>
        </div>
    );
};

// Two cards side by side (stacked below md). wideRight gives the right card
// two thirds of the row, for a list beside a short form.
export const  TwoCol = ({ children, wideRight = false }: { children: React.ReactNode; wideRight?: boolean }) => {
    return <div className={`grid grid-cols-1 gap-4 ${wideRight ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : 'md:grid-cols-2'}`}>{children}</div>;
};

// Spacing here uses arbitrary values (p-[1.25rem], not p-5): Bootstrap's CSS
// also defines p-*/m-* utilities, with !important and a different scale, and
// its py-5 (3rem) used to leave a tall empty band above every card title.
export const Card = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => {
    return (
        <div className="mb-[1rem] rounded-xl border border-[#e5e5e5] bg-white p-[1.25rem] text-left">
            <div className="mb-[1rem] flex min-h-[1.75rem] items-center justify-between gap-2 border-b border-[#eee] pb-[0.75rem]">
                <h3 className="m-0 text-[15px] font-semibold text-[#222]">{title}</h3>
                {action}
            </div>
            {children}
        </div>
    );
};

export const FormGroup = ({ label, children }: { label: string; children: React.ReactNode }) => {
    return (
        <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#888]">{label}</label>
            {children}
        </div>
    );
};

export const inputClassName = "w-full rounded-lg border border-[#ccc] bg-white px-2.5 py-[0.45rem] text-sm text-[#111] outline-none";
export const Input = (props: React.InputHTMLAttributes<HTMLInputElement>) => { return <input className={inputClassName} {...props} />; };
export const Select = (props: React.SelectHTMLAttributes<HTMLSelectElement>) => { return <select className={inputClassName} {...props} />; };
export const Textarea = (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => { return <textarea className={`${inputClassName} min-h-20 resize-y`} {...props} />; };

export const Toggle = ({ checked, onChange, disabled, title }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; title?: string }) => {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            title={title}
            disabled={disabled}
            onClick={() => !disabled && onChange(!checked)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-none p-0 transition-colors duration-200 ${checked ? 'bg-[#7F77DD]' : 'bg-[#bcbcbc]'} ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
        >
            <span
                aria-hidden="true"
                className={`absolute top-0.5 h-5 w-5 rounded-full shadow-md transition-transform duration-200 ease-in-out ${checked ? 'translate-x-[22px]' : 'translate-x-[2px]'}`}
                style={{ background: '#ffffff' }}
            />
        </button>
    );
};

// size="sm" matches SecondaryButton's dimensions, for use inline beside it.
export const PrimaryButton = ({ children, onClick, disabled, size = "md" }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; size?: "md" | "sm" }) => {
    const sizeClass = size === "sm" ? 'border border-transparent px-[0.6rem] py-[0.3rem] text-xs' : 'border-none px-4 py-2 text-[13px]';
    return <button onClick={onClick} disabled={disabled} className={`rounded-lg font-medium text-white ${sizeClass} ${disabled ? 'cursor-not-allowed bg-[#aaa]' : 'cursor-pointer bg-[#7F77DD]'}`}>{children}</button>;
};
export const DangerButton = ({ onClick, children = "Remove", disabled }: { onClick: () => void; children?: React.ReactNode; disabled?: boolean }) => {
    return <button type="button" onClick={onClick} disabled={disabled} className={`rounded-lg border border-[#F7C1C1] bg-transparent px-[0.6rem] py-[0.3rem] text-xs text-[#A32D2D] ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-[#FCEBEB]'}`}>{children}</button>;
};

// A choice between named options (rather than an on/off switch whose "off"
// you have to work out). Native radio inputs, so arrow keys move between
// options and tests can query role "radio" by its label.
export const Segmented = <T extends string>({ label, name, options, value, onChange, disabled }: {
    label: string;
    name: string;
    options: { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
}) => {
    return (
        <div role="radiogroup" aria-label={label} className={`inline-flex rounded-full bg-[#F0EFF6] p-[3px] ${disabled ? 'opacity-60' : ''}`}>
            {options.map(option => {
                const active = option.value === value;
                return (
                    <label
                        key={option.value}
                        className={`relative m-0 rounded-full px-[0.85rem] py-[0.3rem] text-[13px] leading-5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#7F77DD] ${active ? 'bg-white font-medium text-[#534AB7] shadow-[0_1px_3px_rgba(0,0,0,0.12)]' : 'text-[#666]'} ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                        <input
                            type="radio"
                            name={name}
                            value={option.value}
                            checked={active}
                            disabled={disabled}
                            onChange={() => onChange(option.value)}
                            className="absolute h-px w-px overflow-hidden opacity-0"
                        />
                        {option.label}
                    </label>
                );
            })}
        </div>
    );
};

// One labelled row of a settings panel: label on the left, control on the
// right, with an optional muted hint under the control. Stacks on narrow
// screens (see .admin-setting-row in Admin.css).
export const SettingRow = ({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) => {
    return (
        <div className="admin-setting-row">
            <div className="admin-setting-label">{label}</div>
            <div className="min-w-0">
                <div className="flex min-h-[2.1rem] flex-wrap items-center gap-2">{children}</div>
                {hint && <div className="mt-[0.35rem] text-xs text-[#888]">{hint}</div>}
            </div>
        </div>
    );
};
export const SecondaryButton = ({ children, onClick, disabled, "aria-label": ariaLabel }: { children: React.ReactNode; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; "aria-label"?: string }) => {
    return <button type="button" onClick={onClick} disabled={disabled} aria-label={ariaLabel} className={`rounded-lg border border-[#ccc] bg-transparent px-[0.6rem] py-[0.3rem] text-xs text-[#333] ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>{children}</button>;
};
export const ListItem = ({ left, right }: { left: React.ReactNode; right: React.ReactNode }) => {
    return <div className="flex items-center justify-between border-b border-[#e5e5e5] py-3">
            <div className="flex items-center gap-2.5">{left}</div>
            <div className="flex items-center gap-1.5">{right}</div>
        </div>
};
export const ItemInfo = ({ name, meta }: { name: string; meta: string }) =>{
    return <div>
            <div className="text-sm font-medium text-left">{name}</div>
            <div className="mt-0.5 text-xs text-[#888] text-left">{meta}</div>
        </div>
};
// z-[1050] (Bootstrap's modal layer) so the backdrop covers the navbar and
// the sticky .page-header, which both sit at z-index 1000.
export const Modal = ({ title, onClose, children, size = "sm" }: { title: string; onClose: () => void; children: React.ReactNode; size?: "sm" | "lg" }) => {
    useBodyScrollLock();
    return (
        <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
            <div className={`w-full ${size === "lg" ? "max-w-lg" : "max-w-sm"} rounded-xl bg-white p-5`} onClick={(e) => e.stopPropagation()}>
                <div className="mb-4 flex items-center justify-between border-b border-[#e5e5e5] pb-3">
                    <div className="text-sm font-medium">{title}</div>
                    <button onClick={onClose} className="cursor-pointer border-none bg-transparent text-lg leading-none text-[#888]">&times;</button>
                </div>
                {children}
            </div>
        </div>
    );
};

export const EmptyState = ({ message }: { message: string }) => {
    return <div className="p-8 text-center text-sm text-[#888]">{message}</div>;
};
export const ErrorMsg = () =>{
    return <p className="text-xs text-[#A32D2D]">Something went wrong. Try again.</p>;
};

export type BadgeVariant = 'purple' | 'green' | 'red' | 'gray' | 'amber'
export const BADGE_STYLES: Record<BadgeVariant, string> = {
    purple: 'bg-[#EEEDFE] text-[#534AB7]',
    green:  'bg-[#EAF3DE] text-[#3B6D11]',
    red:    'bg-[#FCEBEB] text-[#A32D2D]',
    gray:   'bg-[#F1EFE8] text-[#5F5E5A]',
    amber:  'bg-[#FAEEDA] text-[#854F0B]',
}
export const Badge = ({ label, variant }: { label: string; variant: BadgeVariant }) => {
    return <span className={`${BADGE_STYLES[variant]} inline-flex items-center rounded-full px-2 py-[2px] text-[11px] font-medium`}>{label}</span>;
};

export const AVATAR_COLORS = [
    { bg: 'bg-[#EEEDFE]', text: 'text-[#534AB7]' },
    { bg: 'bg-[#FAEEDA]', text: 'text-[#854F0B]' },
    { bg: 'bg-[#E1F5EE]', text: 'text-[#0F6E56]' },
    { bg: 'bg-[#E6F1FB]', text: 'text-[#185FA5]' },
    { bg: 'bg-[#FBEAF0]', text: 'text-[#993556]' },
]

const AVATAR_SIZE_CLASSES: Record<number, string> = {
    24: 'h-6 w-6 text-[8px]',
    32: 'h-8 w-8 text-[10px]',
    36: 'h-9 w-9 text-xs',
    40: 'h-10 w-10 text-[13px]',
    48: 'h-12 w-12 text-base',
};

export const Avatar = ({ name, photoUrl, rounded = false, size = 36 }: { name: string; photoUrl?: string; rounded?: boolean; size?: number }) => {
    const initials = name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
    const { bg, text } = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length]
    const sizeClass = AVATAR_SIZE_CLASSES[size] ?? AVATAR_SIZE_CLASSES[36]

    return (
        <div className={`${sizeClass} ${rounded ? 'rounded-lg' : 'rounded-full'} ${bg} ${text} flex flex-shrink-0 items-center justify-center overflow-hidden font-medium`}>
        {photoUrl ? <img src={backendUrl(photoUrl)} alt={name} draggable={false} className="h-full w-full object-cover" /> : initials}
        </div>
    )
}

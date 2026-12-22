interface RepositoryInputProps {
  value: string;
  onChange: (value: string) => void;
  sampleMode: boolean;
  disabled?: boolean;
}

export function RepositoryInput({
  value,
  onChange,
  sampleMode,
  disabled = false,
}: RepositoryInputProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="repo-url-input" className="text-xs font-medium text-[#52525B]">
          Public GitHub repository URL
        </label>
        {sampleMode && (
          <span className="border border-black px-1.5 py-0.5 font-mono text-[11px] font-medium tracking-wide text-black">
            SAMPLE MODE
          </span>
        )}
      </div>
      <input
        id="repo-url-input"
        type="url"
        inputMode="url"
        autoComplete="url"
        spellCheck={false}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://github.com/owner/repository"
        className="w-full min-h-[44px] rounded-[2px] border border-[#E4E4E7] bg-white px-3.5 py-2.5 font-mono text-sm text-black placeholder:text-[#52525B] transition-colors focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black disabled:cursor-not-allowed disabled:bg-[#FAFAFA] disabled:text-[#52525B]"
      />
    </div>
  );
}

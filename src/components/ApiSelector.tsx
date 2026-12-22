import { TARGET_APIS, type TargetApi } from '../../engine/types.ts';

interface ApiSelectorProps {
  selectedApi: TargetApi;
  onSelect: (api: TargetApi) => void;
  disabled?: boolean;
}

export function ApiSelector({ selectedApi, onSelect, disabled = false }: ApiSelectorProps) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-xs font-medium text-[#52525B]">Target API</legend>
      <div
        role="radiogroup"
        aria-label="Target API"
        className="flex flex-wrap gap-1.5"
      >
        {TARGET_APIS.map((api) => {
          const isActive = api === selectedApi;
          return (
            <button
              key={api}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => onSelect(api)}
              className={`min-h-[40px] whitespace-nowrap shrink-0 rounded-[2px] border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-not-allowed disabled:opacity-50 ${
                isActive
                  ? 'border-black bg-black text-white'
                  : 'border-[#E4E4E7] bg-white text-black hover:border-black'
              }`}
            >
              {api}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

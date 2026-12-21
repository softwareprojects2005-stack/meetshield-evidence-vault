import { Languages } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  LANGUAGE_OPTIONS,
  normalizeSupportedLanguage,
  type SupportedLanguage,
} from "@/lib/preferences";
import { workspaceText } from "@/lib/workspace-copy";

export function PublicLanguageToggle({
  language,
  onLanguageChange,
}: {
  language: SupportedLanguage;
  onLanguageChange: (language: SupportedLanguage) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={workspaceText(language, "Choose language")}
          title={workspaceText(language, "Choose language")}
        >
          <Languages className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(value) => onLanguageChange(normalizeSupportedLanguage(value))}
        >
          {LANGUAGE_OPTIONS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

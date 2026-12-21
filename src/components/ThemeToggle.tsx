import { Monitor, Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/lib/theme";
import type { ThemeMode } from "@/lib/theme";
import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export function ThemeToggle({
  className = "",
  language = "en",
}: {
  className?: string;
  language?: SupportedLanguage;
}) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const options: Array<{ value: ThemeMode; label: WorkspaceCopyKey; icon: typeof Sun }> = [
    { value: "light", label: "Light theme", icon: Sun },
    { value: "dark", label: "Dark theme", icon: Moon },
    { value: "system", label: "Device default", icon: Monitor },
  ];
  const selectedThemeKey =
    theme === "light" ? "Light theme" : theme === "dark" ? "Dark theme" : "Device default";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`size-9 ${className}`}
          aria-label={workspaceText(language, "Theme: {theme}. Open theme menu", {
            theme: workspaceText(language, selectedThemeKey),
          })}
          title={workspaceText(language, "Theme settings")}
        >
          {theme === "system" ? (
            <Monitor className="size-4" aria-hidden="true" />
          ) : isDark ? (
            <Moon className="size-4" aria-hidden="true" />
          ) : (
            <Sun className="size-4" aria-hidden="true" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => setTheme(value as ThemeMode)}
        >
          {options.map((option) => {
            const Icon = option.icon;
            return (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                className={theme === option.value ? "text-foreground" : "text-muted-foreground"}
              >
                <Icon
                  className={theme === option.value ? "text-primary" : undefined}
                  aria-hidden="true"
                />
                {workspaceText(language, option.label)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

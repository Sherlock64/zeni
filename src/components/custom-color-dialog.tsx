import { type CSSProperties, type FormEvent, useRef, useState } from "react";
import { HexColorPicker } from "react-colorful";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ZeniLogo } from "@/components/zeni-logo";
import { HEX_COLOR_ERROR, parseHexColor, setPrimaryColor, usePrimaryColor } from "@/hooks/use-primary-color";
import { focusFirstInvalid } from "@/lib/focus";
import type { ColorPreviewProps, CustomColorDialogProps, CustomColorFormProps } from "@/types/ui";

function ColorPreview({ color }: ColorPreviewProps) {
  const tokens = { "--primary": color, "--ring": color, "--sidebar-primary": color } as CSSProperties;

  return (
    <div
      inert
      data-slot="color-preview"
      className="flex min-w-0 flex-1 flex-col gap-4 rounded-lg border bg-background p-4"
      style={tokens}
    >
      <p className="text-sm text-muted-foreground">Preview</p>
      <div className="flex items-center gap-2">
        <ZeniLogo />
        <span className="font-semibold">Zeni</span>
      </div>
      <Button type="button" className="self-start">
        Import file
      </Button>
      <span className="self-start rounded-lg bg-sidebar-accent px-3 py-2 text-sm font-medium text-sidebar-primary">
        Transactions
      </span>
      <Input readOnly value="Focused field" className="border-ring ring-3 ring-ring/50" />
    </div>
  );
}

function CustomColorForm({ onClose }: CustomColorFormProps) {
  const [color, setColor] = useState(usePrimaryColor());
  const [text, setText] = useState(color);
  const [error, setError] = useState<string>();
  const form = useRef<HTMLFormElement>(null);

  function pick(value: string) {
    setColor(value);
    setText(value);
    setError(undefined);
  }

  function type(value: string) {
    setText(value);
    setError(undefined);
    const parsed = parseHexColor(value);
    if (parsed) setColor(parsed);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseHexColor(text);
    if (!parsed) {
      setError(HEX_COLOR_ERROR);
      requestAnimationFrame(() => focusFirstInvalid(form.current));
      return;
    }
    setPrimaryColor(parsed);
    onClose();
  }

  return (
    <form ref={form} onSubmit={submit} className="flex min-w-0 flex-col gap-5" noValidate>
      <div className="flex gap-6">
        <div className="flex w-64 shrink-0 flex-col gap-4">
          <HexColorPicker color={color} onChange={pick} onPointerDown={() => pick(color)} />
          <TextField
            label="Hex colour"
            name="hex"
            className="w-28 font-mono"
            autoComplete="off"
            spellCheck={false}
            value={text}
            error={error}
            onChange={(event) => type(event.target.value)}
          />
        </div>
        <ColorPreview color={color} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Use this colour</Button>
      </div>
    </form>
  );
}

export function CustomColorDialog({ open, onOpenChange, onCloseAutoFocus }: CustomColorDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        className="gap-5 p-6 sm:max-w-xl"
      >
        <DialogTitle className="text-lg font-semibold">Custom colour</DialogTitle>
        <CustomColorForm onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

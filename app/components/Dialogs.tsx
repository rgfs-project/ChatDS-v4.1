import { useEffect, useState, type ReactNode } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as Dialog from "@radix-ui/react-dialog";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  tone?: "danger" | "default";
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onOpenChange,
  tone = "danger",
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="overlay" />
        <AlertDialog.Content className="dialog">
          <AlertDialog.Title className="dialog__title">{title}</AlertDialog.Title>
          <AlertDialog.Description className="dialog__description">
            {description}
          </AlertDialog.Description>
          <div className="dialog__actions">
            <AlertDialog.Cancel className="secondary">Cancel</AlertDialog.Cancel>
            <AlertDialog.Action
              className={tone === "danger" ? "danger" : "primary"}
              onClick={onConfirm}
            >
              {confirmLabel}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

interface TextPromptDialogProps {
  open: boolean;
  title: string;
  description?: string;
  label: string;
  initialValue: string;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onOpenChange: (open: boolean) => void;
}

export function TextPromptDialog({
  open,
  title,
  description,
  label,
  initialValue,
  confirmLabel,
  onConfirm,
  onOpenChange,
}: TextPromptDialogProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const trimmed = value.trim();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title className="dialog__title">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="dialog__description">{description}</Dialog.Description>
          ) : null}
          <form
            className="dialog__body"
            onSubmit={(event) => {
              event.preventDefault();
              if (trimmed.length === 0) return;
              onConfirm(trimmed);
              onOpenChange(false);
            }}
          >
            <div className="field">
              <label className="field__label" htmlFor="prompt-input">
                {label}
              </label>
              <input
                id="prompt-input"
                value={value}
                autoFocus
                onChange={(event) => setValue(event.target.value)}
              />
            </div>
            <div className="dialog__actions">
              <Dialog.Close className="secondary">Cancel</Dialog.Close>
              <button type="submit" className="primary" disabled={trimmed.length === 0}>
                {confirmLabel}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ChoiceDialogProps {
  open: boolean;
  title: string;
  description?: string;
  options: { value: string; label: string }[];
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
}

export function ChoiceDialog({
  open,
  title,
  description,
  options,
  confirmLabel,
  onConfirm,
  onOpenChange,
}: ChoiceDialogProps) {
  const [value, setValue] = useState(options[0]?.value ?? "");

  useEffect(() => {
    if (open) setValue(options[0]?.value ?? "");
  }, [open, options]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title className="dialog__title">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="dialog__description">{description}</Dialog.Description>
          ) : null}
          <div className="dialog__body field">
            <label className="field__label" htmlFor="choice-input">
              Project
            </label>
            <select
              id="choice-input"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            >
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="dialog__actions">
            <Dialog.Close className="secondary">Cancel</Dialog.Close>
            <button
              type="button"
              className="primary"
              onClick={() => {
                onConfirm(value);
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

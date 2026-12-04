import { useEffect, useRef, useState } from "react";
import { json } from "@codemirror/lang-json";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import Check from "lucide-react/dist/esm/icons/check.mjs";
import Copy from "lucide-react/dist/esm/icons/copy.mjs";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
import { IconButton } from "./button";

export type CodeBlockLanguage = "shell" | "json";

const shellLanguage = StreamLanguage.define(shell);
const themeCompartment = new Compartment();

interface GithubPalette {
  foreground: string;
  gutter: string;
  selection: string;
  keyword: string;
  property: string;
  string: string;
  constant: string;
  punctuation: string;
}

const darkPalette: GithubPalette = {
  foreground: "#e6edf3",
  gutter: "#6e7681",
  selection: "rgba(56, 139, 253, 0.28)",
  keyword: "#ff7b72",
  property: "#79c0ff",
  string: "#7ee787",
  constant: "#ffa657",
  punctuation: "#8b949e",
};

const lightPalette: GithubPalette = {
  foreground: "#1f2328",
  gutter: "#8c959f",
  selection: "rgba(9, 105, 218, 0.18)",
  keyword: "#cf222e",
  property: "#0550ae",
  string: "#116329",
  constant: "#953800",
  punctuation: "#57606a",
};

function buildGithubTheme(palette: GithubPalette, dark: boolean): Extension {
  const viewTheme = EditorView.theme(
    {
      "&": {
        backgroundColor: "transparent",
        color: palette.foreground,
        fontSize: "12px",
      },
      "&.cm-focused": { outline: "none" },
      ".cm-scroller": {
        overflowX: "auto",
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
        lineHeight: "1.6",
      },
      ".cm-content": {
        padding: "10px 12px 10px 0",
        caretColor: "transparent",
      },
      ".cm-line": { padding: "0 4px 0 6px" },
      ".cm-gutters": {
        backgroundColor: "transparent",
        color: palette.gutter,
        border: "none",
        userSelect: "none",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        padding: "0 8px 0 12px",
        minWidth: "32px",
      },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        {
          backgroundColor: `${palette.selection} !important`,
        },
    },
    { dark },
  );

  const highlight = HighlightStyle.define([
    { tag: [tags.keyword, tags.operator, tags.standard(tags.variableName)], color: palette.keyword },
    { tag: [tags.propertyName, tags.attributeName], color: palette.property },
    { tag: [tags.string, tags.special(tags.string)], color: palette.string },
    {
      tag: [tags.number, tags.bool, tags.null, tags.atom, tags.definition(tags.variableName)],
      color: palette.constant,
    },
    {
      tag: [tags.punctuation, tags.brace, tags.squareBracket, tags.separator, tags.comment, tags.meta],
      color: palette.punctuation,
    },
  ]);

  return [viewTheme, syntaxHighlighting(highlight)];
}

const githubDark = buildGithubTheme(darkPalette, true);
const githubLight = buildGithubTheme(lightPalette, false);

function languageExtension(language: CodeBlockLanguage): Extension {
  return language === "json" ? json() : shellLanguage;
}

export function CodeBlock({
  title,
  code,
  language,
  copyable = false,
  className,
}: {
  title: string;
  code: string;
  language: CodeBlockLanguage;
  copyable?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [copied, setCopied] = useState(false);
  const { mode } = useTheme();
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const { notify } = useToast();

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ "aria-label": title }),
        themeCompartment.of(modeRef.current === "dark" ? githubDark : githubLight),
        languageExtension(language),
      ],
    });
    const view = new EditorView({ state, parent });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [code, language, title]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.reconfigure(mode === "dark" ? githubDark : githubLight),
    });
  }, [mode]);

  const handleCopy = async () => {
    try {
      await copyText(code);
      setCopied(true);
      notify("已复制到剪贴板");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      notify("复制失败", "请选中内容手动复制", "danger");
    }
  };

  const dark = mode === "dark";

  return (
    <div
      className={cn(
        "overflow-hidden rounded-md border border-app-border",
        dark ? "bg-[#0d1117]" : "bg-[#f6f8fa]",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between border-b border-app-border px-3 py-1.5",
          dark ? "bg-[#161b22]" : "bg-[#eef1f5]",
        )}
      >
        <span className="text-xs font-medium text-app-foreground">{title}</span>
        {copyable && (
          <IconButton aria-label={`复制 ${title}`} title="复制" className="size-6" onClick={() => void handleCopy()}>
            {copied ? <Check aria-hidden="true" className="text-app-primary" /> : <Copy aria-hidden="true" />}
          </IconButton>
        )}
      </div>
      <div ref={containerRef} />
    </div>
  );
}

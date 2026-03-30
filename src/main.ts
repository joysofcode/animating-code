import {
  createHighlighter,
  type HighlighterCore,
  type BundledLanguage,
  type BundledTheme,
} from 'shiki';
import { codeToKeyedTokens, createMagicMoveMachine } from './shiki-magic-move/core';
import { MagicMoveRenderer } from './shiki-magic-move/renderer';
import type { MagicMoveDifferOptions, MagicMoveRenderOptions } from './shiki-magic-move/types';
import './shiki-magic-move/style.css';

interface MagicMoveOptions extends MagicMoveRenderOptions, MagicMoveDifferOptions {
  lang: BundledLanguage;
  theme: BundledTheme;
}

const highlighter = await createHighlighter({
  langs: ['ts'],
  themes: ['poimandres'],
});

class MagicMove {
  private machine: ReturnType<typeof createMagicMoveMachine>;
  private renderer: MagicMoveRenderer;

  constructor(
    target: Element,
    highlighter: HighlighterCore,
    code: string,
    options: MagicMoveOptions,
  ) {
    const { lang, theme, lineNumbers = false } = options;

    const pre = document.createElement('pre');
    pre.className = 'shiki-magic-move-container';
    target.appendChild(pre);

    // create the Shiki Magic Move machine
    this.machine = createMagicMoveMachine(
      (code) => codeToKeyedTokens(highlighter, code, { lang, theme }, lineNumbers),
      options,
    );

    // create the Shiki Magic Move renderer
    this.renderer = new MagicMoveRenderer(pre, options);

    // initial render
    this.update(code);
  }

  // update the machine and DOM
  update(code: string) {
    this.machine.commit(code);
    this.renderer.render(this.machine.current);
  }
}

const target = document.querySelector<HTMLDivElement>('#app')!;

const steps = {
  before: 'let bool = true;',
  after: 'let bool = false;',
};

const code = new MagicMove(target, highlighter, steps.before, {
  lang: 'ts',
  theme: 'poimandres',
});

let toggle = false;

document.addEventListener('click', () => {
  code.update(toggle ? steps.before : steps.after);
  toggle = !toggle;
});

import type { KeyedToken } from 'shiki-magic-move/types';
import type { KeyedTokensInfo, MagicMoveRenderOptions } from './types';

interface PromiseWithResolve<T = void> extends Promise<T> {
	resolve: (value: T) => void;
}

const CLASS_PREFIX = 'shiki-magic-move';
const CLASS_LEAVE_TO = `${CLASS_PREFIX}-leave-to`;
const CLASS_LEAVE_ACTIVE = `${CLASS_PREFIX}-leave-active`;
const CLASS_ENTER_FROM = `${CLASS_PREFIX}-enter-from`;
const CLASS_ENTER_ACTIVE = `${CLASS_PREFIX}-enter-active`;
const CLASS_MOVE = `${CLASS_PREFIX}-move`;

export const defaultOptions: Required<MagicMoveRenderOptions> = {
	globalScale: 1,
	duration: 500,
	delayMove: 0.3,
	delayLeave: 0.1,
	delayEnter: 0.7,
	delayContainer: 0.4,
	stagger: 0,
	easing: 'ease',
	animateContainer: false,
	containerStyle: false,
};

export class MagicMoveRenderer {
	// holds DOM elements to render
	private mapDOM = new Map<string, HTMLElement>();
	// code container
	private container: HTMLElement;
	// we measure element x,y coordinates relative to anchor
	private anchor: HTMLElement;
	// keeps track of old transitions to cancel them if we run render again
	private previousPromises: PromiseWithResolve[] = [];
	// avoid enter animation on first render
	private isFirstRender = true;
	// animation options
	public options: Required<MagicMoveRenderOptions>;

	constructor(target: HTMLElement, options: MagicMoveRenderOptions = {}) {
		// merge options
		this.options = { ...defaultOptions, ...options };
		// assign container to target
		this.container = target;

		// create top left anchor
		this.anchor = document.createElement('span');
		this.anchor.style.position = 'absolute';
		this.anchor.style.top = '0';
		this.anchor.style.left = '0';
		this.anchor.style.height = '1px';
		this.anchor.style.width = '1px';
		this.container.prepend(this.anchor);
	}

	// renders tokens with animation
	render(step: KeyedTokensInfo): Promise<void> {
		// set CSS variables on container
		this.setCSSVariables();

		// create new map of the DOM
		const newDOMMap = new Map<string, HTMLElement>();

		// move tokens using FLIP
		const move: HTMLElement[] = [];
		// enter tokens fade in
		const enter: HTMLElement[] = [];
		// leave tokens fade out
		const leave: HTMLElement[] = [];

		// for transition cleanup
		const promises: (() => PromiseWithResolve)[] = [];

		// cancel old transitions
		this.previousPromises.forEach((promise) => promise.resolve());
		this.previousPromises = [];

		// scheduled transitions
		const postReflow: (() => void)[] = [];

		// record current element position
		const position = new Map<HTMLElement, { x: number; y: number }>();
		const anchorRect = this.anchor.getBoundingClientRect();
		for (const el of this.mapDOM.values()) {
			const elRect = el.getBoundingClientRect();
			position.set(el, {
				x: elRect.x - anchorRect.x,
				y: elRect.y - anchorRect.y,
			});
		}

		// create DOM elements from tokens
		const newChildren = step.tokens.map((token) => {
			if (this.mapDOM.has(token.key)) {
				// if element exists move it to new DOM and remove it
				const el = this.mapDOM.get(token.key)!;
				el.style.outline = '1px solid orange';
				this.applyElementContent(el, token);
				postReflow.push(() => {
					// schedule element style transition
					this.applyElementStyle(el, token);
				});
				move.push(el);
				newDOMMap.set(token.key, el);
				this.mapDOM.delete(token.key);
				return el;
			} else {
				const el = document.createElement(token.content === '\n' ? 'br' : 'span');
				el.style.outline = '1px solid green';
				this.applyElement(el, token);
				enter.push(el);
				newDOMMap.set(token.key, el);
				return el;
			}
		});

		// anything left in the DOM map should leave
		for (const [_, el] of this.mapDOM) {
			if (el.tagName === 'BR') continue;
			el.style.outline = '1px solid red';
			leave.push(el);
		}

		// leave elements stay in DOM so we can fade them out
		for (const el of leave) el.style.position = 'absolute';

		// update DOM
		this.container.replaceChildren(this.anchor, ...newChildren, ...leave);
		this.mapDOM = newDOMMap;

		// handle leave
		leave.forEach((el) => {
			// remove it from the regular document flow
			el.style.position = 'absolute';

			// set it to the previous position
			const pos = position.get(el)!;
			el.style.top = `${pos.y}px`;
			el.style.left = `${pos.x}px`;

			// add transition with delay
			el.classList.add(CLASS_LEAVE_ACTIVE);

			// schedule transition
			postReflow.unshift(() => {
				// set opacity to zero
				el.classList.add(CLASS_LEAVE_TO);
			});

			// schedule cleanup
			promises.push(
				this.registerTransitionEnd(el, () => {
					el.classList.remove(CLASS_LEAVE_ACTIVE);
					el.remove();
				}),
			);
		});

		if (!this.isFirstRender) {
			// handle enter
			enter.forEach((el) => {
				// start at zero opacity
				el.classList.add(CLASS_ENTER_FROM);
				// add transition and delay
				el.classList.add(CLASS_ENTER_ACTIVE);

				// schedule transition
				postReflow.push(() => {
					// animate opacity
					el.classList.remove(CLASS_ENTER_FROM);
				});

				// schedule cleanup
				promises.push(
					this.registerTransitionEnd(el, () => {
						el.classList.remove(CLASS_ENTER_FROM);
						el.classList.remove(CLASS_ENTER_ACTIVE);
					}),
				);
			});
		}

		// handle move
		move.forEach((el) => {
			// FIRST: get the initial position
			const oldPos = position.get(el)!;

			// LAST: get the last position
			const newRect = el.getBoundingClientRect();
			// position is relative to anchor if container size changes
			const newPos = {
				x: newRect.x - anchorRect.x,
				y: newRect.y - anchorRect.y,
			};

			// INVERT: set element to initial position
			const dx = oldPos.x - newPos.x;
			const dy = oldPos.y - newPos.y;

			// apply transform
			el.style.transform = `translate(${dx}px, ${dy}px)`;
			el.style.transitionDuration = el.style.transitionDelay = '0ms';

			// schedule transition
			postReflow.unshift(() => {
				// add transition
				el.classList.add(CLASS_MOVE);
				// PLAY: animate element to actual position
				el.style.transform = el.style.transitionDuration = el.style.transitionDelay = '';
			});

			// schedule cleanup
			promises.push(
				this.registerTransitionEnd(el, () => {
					el.classList.remove(CLASS_MOVE);
				}),
			);
		});

		// apply DOM layout changes
		this.forceReflow();
		// run the scheduled transitions
		postReflow.forEach((cb) => cb());

		// run cleanup after transitions
		const actualPromises = promises.map((promise) => promise());
		// store for manual cleanup if another render is triggered
		this.previousPromises = actualPromises;

		// don't play transitions on the first render
		this.isFirstRender = false;

		// return promise for start and finish callbacks
		return Promise.all(actualPromises).then();
	}

	setCSSVariables() {
		this.container.style.setProperty('--smm-duration', `${this.options.duration}ms`);
		this.container.style.setProperty('--smm-delay-move', `${this.options.delayMove}`);
		this.container.style.setProperty('--smm-delay-leave', `${this.options.delayLeave}`);
		this.container.style.setProperty('--smm-delay-enter', `${this.options.delayEnter}`);
		this.container.style.setProperty('--smm-easing', this.options.easing);
	}

	private applyElement(el: HTMLElement, token: KeyedToken) {
		this.applyElementContent(el, token);
		this.applyElementStyle(el, token);
	}

	private applyElementContent(el: HTMLElement, token: KeyedToken) {
		if (token.content !== '\n') {
			el.textContent = token.content;
			el.classList.add(`${CLASS_PREFIX}-item`);
		}
	}

	private applyElementStyle(el: HTMLElement, token: KeyedToken) {
		if (token.color) el.style.color = token.color;
	}

	private registerTransitionEnd(el: HTMLElement, cb: () => void) {
		return () => {
			let resolved = false;
			let resolve = () => {};

			// race the promise so it can be canceled next render
			const promise = Promise.race([
				Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => cb()),
				new Promise<void>((r) => {
					resolve = () => {
						if (resolved) return;
						resolved = true;
						cb();
						r();
					};
				}),
			]) as PromiseWithResolve;
			promise.resolve = resolve;
			return promise;
		};
	}

	private forceReflow() {
		return document.body.offsetHeight;
	}
}

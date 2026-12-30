import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react'
import { Icon, type IconName, type IconSize } from './Icons'
import { composing } from './ime'
import { t } from '../../shared/i18n'

// The shared parts of every screen: buttons, icon buttons, badges, fields, surfaces, menus, pickers,
// segments, choices, dialogs, notices, empty states, pages and setting rows. Each one is a class in
// styles.css ("Parts") drawn from the tokens, so a theme changes them through its tokens.
// GalleryPage shows every variant and state.
// Parts that know about tasks and questions stay in parts.tsx.

export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ')

// Scrolling and other motion follow the system's reduce motion setting.
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Buttons. default is the plain one; primary is the one action a screen leads to; danger loses
// something; ghost has no border until hovered; link reads as text. lg is for a screen's one step.
export type ButtonVariant = 'default' | 'primary' | 'danger' | 'ghost' | 'link'
export type ButtonSize = 'lg' | 'md' | 'sm'

export function buttonClass(variant: ButtonVariant = 'default', size: ButtonSize = 'md', extra?: string): string {
  if (variant === 'link') return cx('link', size === 'sm' && 'small', extra)
  return cx('btn', variant !== 'default' && `btn-${variant}`, size !== 'md' && `btn-${size}`, extra)
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant, size, className, type = 'button', ...rest }, ref) {
  return <button ref={ref} type={type} className={buttonClass(variant, size, className)} {...rest} />
})

// A button that shows only an icon. The label is its name for screen readers and its tooltip.
// children replace the icon for a moment (the dock's "close?" step); then they are its name.
type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string
  icon: IconName
  size?: IconSize
  on?: boolean // the place or panel it stands for is the current one
  badge?: ReactNode // a count over the icon (the rail)
  children?: ReactNode
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, size = 'md', on, badge, children, className, title, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={children ? undefined : label}
      title={title ?? label}
      className={cx('icon-btn', `icon-btn-${size}`, on && 'on', !!children && 'has-text', className)}
      {...rest}
    >
      {children ?? <Icon name={icon} size={size} />}
      {badge}
    </button>
  )
})

// Badges: a short label or a count. tone colours it; shape is a box (tags), a pill (status chips)
// or a round count; fill is an outline, a soft tint or a solid fill (counts, the recommended mark).
// A solid fill comes in accent, good and warn only: those three have a text colour made for them.
export type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad'
export type BadgeShape = 'box' | 'pill' | 'count'
export type BadgeFill = 'outline' | 'soft' | 'solid'
type BadgeLook = { tone?: Tone; shape?: BadgeShape; fill?: BadgeFill; mono?: boolean }

export function badgeClass({ tone = 'neutral', shape = 'box', fill = shape === 'count' ? 'solid' : 'outline', mono }: BadgeLook, extra?: string): string {
  return cx('badge', `badge-${shape}`, `tone-${tone}`, fill !== 'outline' && `badge-${fill}`, mono && 'badge-mono', extra)
}

export function Badge({ tone, shape, fill, mono, className, ...rest }: HTMLAttributes<HTMLSpanElement> & BadgeLook) {
  return <span className={badgeClass({ tone, shape, fill, mono }, className)} {...rest} />
}

// A pill that does something when pressed (the top bar's counts, a filter). on: the filter in use.
export function Chip({ tone, on, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; on?: boolean }) {
  return <button type={type} className={badgeClass({ tone: on ? 'accent' : tone, shape: 'pill' }, cx('chip-button', on && 'on', className))} {...rest} />
}

// Text fields, one look for all: a field border in --line-strong, the focus colour when focused.
// compact is the small size for toolbars; mono is for paths, commands and addresses.
type FieldLook = { compact?: boolean; mono?: boolean }
const fieldClass = ({ compact, mono }: FieldLook, extra?: string) => cx('input', compact && 'input-sm', mono && 'input-mono', extra)

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldLook>(function Input({ compact, mono, className, ...rest }, ref) {
  return <input ref={ref} className={fieldClass({ compact, mono }, className)} {...rest} />
})

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & FieldLook>(function TextArea(
  { compact, mono, className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={fieldClass({ compact, mono }, cx('input-area', className))} {...rest} />
})

// Surfaces: a bordered panel. sunk sits one step deeper (panel-2) inside another surface; pad is
// sm (8px) or md (12px); interactive brightens the border on hover; on is the selected one (an
// accent-soft tint and a 2px bar on the left edge); tone colours the border for a waiting ask.
type SurfaceLook = { pad?: 'sm' | 'md' | 'none'; sunk?: boolean; interactive?: boolean; on?: boolean; tone?: Tone }

function surfaceClass({ pad = 'md', sunk, interactive, on, tone }: SurfaceLook, extra?: string): string {
  return cx('surface', sunk && 'sunk', pad !== 'none' && `pad-${pad}`, interactive && 'interactive', on && 'on', tone && tone !== 'neutral' && `tone-${tone}`, extra)
}

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & SurfaceLook>(function Card({ pad, sunk, interactive, on, tone, className, ...rest }, ref) {
  return <div ref={ref} className={surfaceClass({ pad, sunk, interactive, on, tone }, className)} {...rest} />
})

// Nothing to show yet: what is missing and, when there is one, the way to fill it.
export function EmptyState({ title, children, action, className }: { title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('empty-state', className)}>
      {title && <p className="empty-title">{title}</p>}
      {children && <div>{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

// A notice in the flow of a screen. error interrupts (role=alert); warn and info wait their turn
// (role=status). bar is the full-width strip at the top of the main area.
export function Notice({
  tone = 'info',
  title,
  children,
  action,
  bar,
  className,
}: {
  tone?: 'error' | 'warn' | 'info'
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
  bar?: boolean
  className?: string
}) {
  return (
    <div className={cx('notice', `notice-${tone}`, bar && 'notice-bar', className)} role={tone === 'error' ? 'alert' : 'status'}>
      {title && <b>{title}</b>}
      {children && <span>{children}</span>}
      {action}
    </div>
  )
}

// Menus: a list of actions that pops out of a button. The chosen entry (else the first) takes focus;
// the arrows, Home, End and a typed first letter move; Esc closes and puts focus back where it was;
// Tab, a scroll and a click outside close. `within` is the box the menu belongs to (with its
// button), so pressing that button again only toggles it. The menu hangs from that box, above it
// when there is no room under it, and never leaves the window (`end`: lined up with its right edge).
type MenuApi = { close: (refocus: boolean) => void }
const MenuContext = createContext<MenuApi>({ close: () => undefined })
const ITEMS = '[role^="menuitem"]'
const GAP = 4
const EDGE = 8

export function menuPlace(anchor: { left: number; right: number; top: number; bottom: number }, size: { width: number; height: number }, view: { width: number; height: number }, end: boolean): CSSProperties {
  const under = view.height - anchor.bottom - GAP - EDGE
  const over = anchor.top - GAP - EDGE
  const up = size.height > under && over > under
  const left = Math.max(EDGE, Math.min(end ? anchor.right - size.width : anchor.left, view.width - size.width - EDGE))
  return { left, ...(up ? { bottom: view.height - anchor.top + GAP } : { top: anchor.bottom + GAP }), maxHeight: Math.max(up ? over : under, 120) }
}

export function Menu({
  label,
  onClose,
  within,
  end = false,
  className,
  children,
}: {
  label: string
  onClose: () => void
  within?: RefObject<HTMLElement | null>
  end?: boolean
  className?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  // Measured at the corner: near the right edge of the window it would be squeezed by what is left there.
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden', left: 0, top: 0 })
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const api = useRef<MenuApi>({
    close: refocus => {
      if (refocus) returnTo.current?.focus()
      closeRef.current()
    },
  })

  useLayoutEffect(() => {
    const menu = box.current
    const anchor = within?.current ?? menu?.parentElement
    if (!menu || !anchor) return
    setPlace(menuPlace(anchor.getBoundingClientRect(), { width: menu.offsetWidth, height: menu.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, end))
  }, [within, end])

  useEffect(() => {
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const menu = box.current
    const first = menu?.querySelector<HTMLElement>(`${ITEMS}[aria-checked="true"]`) ?? menu?.querySelector<HTMLElement>(ITEMS)
    first?.focus({ preventScroll: true })
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!menu?.contains(target) && !within?.current?.contains(target)) closeRef.current()
    }
    // What it hangs from moves under a scroll or a resize, so it closes.
    const moved = (event: Event) => {
      if (!(event.target instanceof Node && menu?.contains(event.target))) closeRef.current()
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [within])

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(box.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const focus = (i: number) => items[(i + items.length) % items.length]?.focus()
    const moves: Record<string, () => void> = {
      ArrowDown: () => focus(at + 1),
      ArrowUp: () => focus(at - 1),
      Home: () => focus(0),
      End: () => focus(items.length - 1),
      Escape: () => api.current.close(true),
    }
    if (event.key === 'Tab') return closeRef.current()
    const letter = event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey ? event.key.toLowerCase() : ''
    const found = letter ? [...items.slice(at + 1), ...items.slice(0, at + 1)].find(item => item.textContent?.trim().toLowerCase().startsWith(letter)) : undefined
    const move = moves[event.key] ?? (found && (() => found.focus()))
    if (!move) return
    event.preventDefault()
    event.stopPropagation()
    move()
  }

  return (
    <MenuContext.Provider value={api.current}>
      <div ref={box} role="menu" aria-label={label} className={cx('menu', className)} style={place} onKeyDown={keys}>
        {children}
      </div>
    </MenuContext.Provider>
  )
}

// One entry. Choosing it closes the menu and puts focus back first, so whatever it opens can take
// focus after. checked: one of several values, the current one marked. hint: a line under it.
export function MenuItem({
  onSelect,
  icon,
  checked,
  hint,
  className,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onSelect: () => void; icon?: IconName; checked?: boolean; hint?: ReactNode }) {
  const menu = useContext(MenuContext)
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      tabIndex={-1}
      className={cx('menu-item', className)}
      onClick={() => {
        menu.close(true)
        onSelect()
      }}
      {...rest}
    >
      {icon && <Icon name={icon} size="sm" />}
      <span className="menu-text">
        <span className="menu-label">{children}</span>
        {hint && <span className="menu-hint">{hint}</span>}
      </span>
      {checked && <Icon name="check" size="sm" />}
    </button>
  )
}

// Text in a menu that is not an entry: what the entries under it are.
export function MenuTitle({ children }: { children: ReactNode }) {
  return <div className="menu-title">{children}</div>
}

export function MenuSeparator() {
  return <hr className="menu-sep" />
}

// A choice among several, drawn by the app: a button with the current one, which opens a menu of
// them (MenuItem checked). `label` says what is chosen, on the button too with `named`; `value` left
// out shows `placeholder`.
export function Picker({
  label,
  named,
  value,
  placeholder,
  icon,
  disabled,
  end,
  className,
  children,
}: {
  label: string
  named?: boolean
  value?: ReactNode
  placeholder?: string
  icon?: IconName
  disabled?: boolean
  end?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  return (
    <span ref={box} className={cx('picker', className)}>
      <button type="button" className="picker-button" title={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(on => !on)}>
        {named ? <span className="picker-label">{label}</span> : <VisuallyHidden>{`${label}: `}</VisuallyHidden>}
        {icon && <Icon name={icon} size="sm" />}
        <span className={cx('picker-value', value === undefined && 'empty')}>{value ?? placeholder}</span>
        <Icon name="chevronDown" size="sm" />
      </button>
      {open && (
        <Menu label={label} within={box} end={end} className="picker-menu" onClose={() => setOpen(false)}>
          {children}
        </Menu>
      )}
    </span>
  )
}

// The arrows in a radio group: they move to the next one and choose it, as the system's own do.
function radioStep<K extends string>(event: KeyboardEvent, i: number, items: readonly { key: K }[], onChange: (key: K) => void, box: HTMLElement | null) {
  const by = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
  if (!by) return
  event.preventDefault()
  const to = (i + by + items.length) % items.length
  onChange(items[to]!.key)
  box?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus()
}

// One of several, a line each, the one in use marked as a radio button is: for values that need a
// word of explanation, or that a person should see all of at once.
export function Choices<K extends string>({
  label,
  items,
  value,
  onChange,
  className,
}: {
  label: string
  items: readonly { key: K; label: ReactNode; hint?: ReactNode; lang?: string }[]
  value: K
  onChange: (key: K) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={cx('choices', className)}>
      {items.map((item, i) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          lang={item.lang}
          aria-checked={item.key === value}
          tabIndex={item.key === value ? 0 : -1}
          className="choice"
          onClick={() => onChange(item.key)}
          onKeyDown={event => radioStep(event, i, items, onChange, box.current)}
        >
          <span className="choice-text">
            {item.label}
            {item.hint && <span className="choice-hint">{item.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}

// Something put away under its name: a press opens it, the chevron turns.
export function Fold({ title, open, className, children }: { title: ReactNode; open?: boolean; className?: string; children: ReactNode }) {
  return (
    <details className={cx('fold', className)} open={open}>
      <summary>
        <Icon name="expand" size="sm" />
        {title}
      </summary>
      {children}
    </details>
  )
}

// Two to five values side by side, one in use: a radio group the arrows move through.
export function Segmented<K extends string>({
  label,
  items,
  value,
  onChange,
  className,
}: {
  label: string
  items: readonly { key: K; label: ReactNode; icon?: IconName }[]
  value: K
  onChange: (key: K) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={cx('segmented', className)}>
      {items.map((item, i) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          aria-checked={item.key === value}
          tabIndex={item.key === value ? 0 : -1}
          className={cx('segment', item.key === value && 'on')}
          onClick={() => onChange(item.key)}
          onKeyDown={event => radioStep(event, i, items, onChange, box.current)}
        >
          {item.icon && <Icon name={item.icon} size="sm" />}
          {item.label}
        </button>
      ))}
    </div>
  )
}

// A modal dialog over a scrim. Focus moves in (to `initial`, else the first control), Tab stays
// inside, Esc or a click on the scrim closes, and focus goes back where it was.
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

export function Dialog({
  label,
  onClose,
  initial,
  className,
  scrimClassName,
  children,
}: {
  label: string
  onClose: () => void
  initial?: RefObject<HTMLElement | null>
  className?: string
  scrimClassName?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const first = initial?.current ?? box.current?.querySelector<HTMLElement>(FOCUSABLE) ?? box.current
    first?.focus()
    return () => {
      if (returnTo?.isConnected) returnTo.focus()
    }
  }, [])
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !composing(event)) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !box.current) return
    const stops = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    if (stops.length === 0) return event.preventDefault()
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const to = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at === stops.length - 1 ? 0 : at + 1
    event.preventDefault()
    stops[to]?.focus()
  }
  return (
    <div className={cx('scrim', scrimClassName)} onMouseDown={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cx('dialog', className)}
        onMouseDown={event => event.stopPropagation()}
        onKeyDown={keys}
      >
        {children}
      </div>
    </div>
  )
}

// Asked before something that can not be taken back: what it is, what goes with it, and a button
// that says what it does. Focus starts on the way out.
export function Confirm({ title, action, disabled, onConfirm, onClose, children }: { title: string; action: string; disabled?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  const stay = useRef<HTMLButtonElement>(null)
  return (
    <Dialog label={title} onClose={onClose} initial={stay} className="ask-dialog">
      <h2>{title}</h2>
      {children}
      <div className="dialog-actions">
        <Button ref={stay} onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="danger"
          disabled={disabled}
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {action}
        </Button>
      </div>
    </Dialog>
  )
}

// A labelled field: its name above it, and what is wrong with what was written under it.
export function Field({ label, error, children, className }: { label: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('field', error && 'field-bad', className)}>
      <span className="field-label">{label}</span>
      {children}
      {error && <span className="error field-error">{error}</span>}
    </label>
  )
}

// The frame of a screen other than home and a session: its title, a line on what it is for, what
// there is to do with it on the right, and its content in one column. `wide` for tables and graphs.
export function Page({ title, lead, actions, wide, className, children }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; wide?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cx('page', wide && 'page-wide', className)}>
      <header className="page-head">
        <div className="page-titles">
          <h1>{title}</h1>
          {lead && <p>{lead}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

// The rest of an explanation, folded: a "자세히" button after the short text opens it under it.
// Inline, so it fits in a hint paragraph or a check row's hint; the button says whether it is open.
export function More({ children, className }: { children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      {' '}
      <button type="button" className={cx('link', 'small', 'more-toggle', className)} aria-expanded={open} aria-controls={id} onClick={() => setOpen(on => !on)}>
        {open ? t('common.less') : t('common.more')}
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size="sm" />
      </button>
      <span id={id} className="more-body" hidden={!open}>
        {children}
      </span>
    </>
  )
}

// Text only screen readers read: a state shown by colour or a mark, said in words.
export function VisuallyHidden({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>
}

// An on and off setting: a switch at the end of its row (SettingRow). `label` names it for screen
// readers when the row's title is not its label.
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={cx('switch', 'setting-switch', checked && 'switch-on')} onClick={onChange}>
      <span className="switch-track">
        <span className="switch-knob" />
      </span>
    </button>
  )
}

// One setting: its name and a line on what it does on the left, its control on the right; the rest
// of the explanation folds under "자세히" (More).
export function SettingRow({ title, hint, more, children, className }: { title: ReactNode; hint?: ReactNode; more?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('setting-row', className)}>
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        {(hint || more) && (
          <p className="setting-hint">
            {hint}
            {more && <More>{more}</More>}
          </p>
        )}
      </div>
      {children !== undefined && <div className="setting-control">{children}</div>}
    </div>
  )
}

// A band of rows in a settings section, with a small heading when the section has several.
export function SettingGroup({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      {title && <h3 className="setting-group-title">{title}</h3>}
      <div className="setting-band">{children}</div>
    </div>
  )
}

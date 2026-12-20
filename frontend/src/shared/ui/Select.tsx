import { createPortal } from 'react-dom'
import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'

const needsPicker =
  typeof CSS !== 'undefined' &&
  typeof HTMLElement.prototype.showPopover === 'function' &&
  !(CSS.supports('appearance: base-select') && CSS.supports('selector(::picker(select))'))

function needsDesktopPicker() {
  return needsPicker && window.matchMedia('(not (pointer: coarse)) and (forced-colors: none)').matches
}

export function Select(props: ComponentProps<'select'>) {
  return needsDesktopPicker() ? <DesktopSelect {...props} /> : <select {...props} />
}

function DesktopSelect(props: ComponentProps<'select'>) {
  const [field, setField] = useState<HTMLSelectElement | null>(null)
  const menu = useRef<HTMLSelectElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    const list = menu.current
    if (!field || !list) return
    const rect = field.getBoundingClientRect()
    list.style.minWidth = rect.width + 'px'
    list.showPopover()
    const above =
      innerHeight - rect.bottom < list.offsetHeight + 8 && rect.top > innerHeight - rect.bottom
    list.style.setProperty(
      '--available-height',
      Math.max(0, (above ? rect.top : innerHeight - rect.bottom) - 12) + 'px',
    )
    list.style.left =
      Math.max(4, Math.min(rect.left, document.documentElement.clientWidth - list.offsetWidth - 4)) +
      'px'
    list.style.top = (above ? rect.top - list.offsetHeight - 4 : rect.bottom + 4) + 'px'
    list.focus({ preventScroll: true })
    const close = (e: Event) => {
      if (e.target !== list) list.hidePopover()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      list.hidePopover()
    }
  }, [field])

  function choose(list: HTMLSelectElement) {
    if (!field || list.selectedIndex < 0 || list.options[list.selectedIndex].disabled) return
    list.hidePopover()
    field.focus({ preventScroll: true })
    if (field.value === list.value) return
    field.value = list.value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  return (
    <>
      <select
        {...props}
        aria-expanded={!!field}
        aria-controls={field ? id : undefined}
        onMouseDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.focus()
        }}
        onClick={(e) => {
          e.preventDefault()
          setField(e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (![' ', 'Enter', 'F4'].includes(e.key) && !(e.altKey && e.key === 'ArrowDown')) return
          e.preventDefault()
          setField(e.currentTarget)
        }}
      />
      {field &&
        createPortal(
          <select
            ref={menu}
            id={id}
            className="select-menu"
            popover="auto"
            aria-label={props['aria-label'] || field.labels?.[0]?.innerText || 'Варианты'}
            size={Math.max(2, Math.min(10, field.options.length))}
            defaultValue={field.value}
            onToggle={(e) => {
              if (e.newState === 'closed') setField(null)
            }}
            onBlur={(e) => e.currentTarget.hidePopover()}
            onClick={(e) => {
              e.preventDefault()
              if (e.target instanceof HTMLOptionElement && !e.target.disabled) choose(e.currentTarget)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                choose(e.currentTarget)
              }
              if (e.key === 'Escape' || e.key === 'Tab') {
                if (e.key === 'Escape') e.preventDefault()
                e.currentTarget.hidePopover()
                field.focus({ preventScroll: true })
              }
            }}
          >
            {props.children}
          </select>,
          field.closest('dialog') ?? document.body,
        )}
    </>
  )
}

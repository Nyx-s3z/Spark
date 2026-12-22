# Spark Customization (.spc) — proposal and command reference

## Purpose
SPK files contain program logic and behavior. SPC files contain presentation and customization rules. A project can contain both files, normally with matching names (for example, main.spk and main.spc). SPC should be optional: a project without an SPC file keeps the current default appearance.

## Confirmed design decisions
- The file extension is .spc.
- Background images use a link/URL value: background-image "https://example.com/image.png".
- Colors use hexadecimal values (#RGB or #RRGGBB; alpha forms may be considered later).
- There is no gradient command.
- Help has an SPK/SPC switch above the search field. Search only searches the selected language's documentation.
- Studio should open individual .spk/.spc files and folders containing either or both.

## Proposed syntax
SPC uses readable commands and selector blocks. Values containing spaces or URLs are quoted. Numeric dimensions are interpreted as pixels unless a unit is supplied.

```spc
theme "dark"
background "#171421"
color "#ffffff"
font "Nunito"

selector "heading" {
  font-size 32
  font-weight "bold"
  text-align "center"
}

selector "button" {
  background "#8b5cf6"
  color "#ffffff"
  radius 12
  padding 12
  hover {
    background "#a78bfa"
    scale 1.05
  }
}
```

## Command registry

### Basic appearance
background, background-image, color, opacity, theme, border, border-color, border-width, radius, shadow, blur, visibility, display, overflow.

### Typography
font, font-size, font-weight, font-style, text-align, text-decoration, text-transform, letter-spacing, line-height, text-shadow, word-spacing, text-overflow, text-wrap.

### Positioning and layout
position, top, bottom, left, right, width, height, min-width, max-width, min-height, max-height, margin, padding, align, justify, direction, gap, z-index.

### GUI components
button-style, input-style, container-style, card-style, panel-style, menu-style, dropdown-style, checkbox-style, slider-style, tooltip-style, modal-style, scrollbar-style, icon-style, image-style.

### States and interactions
hover, active, focus, disabled, selected, checked, transition, transition-speed, cursor, animation, animation-speed, animation-delay, transform, rotate, scale.

### Animations and effects
fade-in, fade-out, slide-in, slide-out, bounce, pulse, shake, spin, glow, outline, filter, brightness, saturation, contrast, grayscale.

### Responsive design
screen, mobile, tablet, desktop, orientation, breakpoint, hide-on, show-on, responsive-width, responsive-height.

### GUI and window customization
window-background, window-border, window-radius, window-shadow, window-size, window-position, titlebar, sidebar, toolbar, navigation.

### CLI customization
terminal-background, terminal-color, terminal-font, terminal-size, terminal-cursor, terminal-prompt, terminal-selection, terminal-scrollbar, terminal-error-color, terminal-success-color.

### Advanced customization
selector, class, apply, inherit, reset, default, variable, import, override, important, platform, accessibility.

## URL and color rules
background-image accepts an HTTP(S) URL or a project-relative asset path. URL values must be quoted. For remote URLs, the image host must permit browser loading. Color-valued commands accept hexadecimal color strings; named colors are intentionally not part of SPC's color syntax.

## Implementation notes
This reference records the complete approved command surface. The Studio work in this change adds .spc file/folder opening, file saving with the correct extension, and separate SPK/SPC help search. The visual style interpreter and live application of SPC rules are a follow-up implementation layer; the command list is not a claim that every style command is executable yet.

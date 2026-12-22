# main.spc
# Global page appearance: all colors use hex values.
theme "light"
background "#f5f3ff"
color "#252033"
font "Nunito"
background-image "https://example.com/background.png"

# Reusable style class.
class "primary" {
  background "#c4a1ff"
  color "#ffffff"
  radius 12
  padding 12
}

selector "heading" {
  font-size 32
  font-weight "bold"
  text-align "center"
  fade-in
}

selector "button" {
  apply "primary"
  transition "all .2s ease"
  cursor "pointer"
  hover {
    background "#d7b8ff"
    scale 1.03
  }
  focus {
    outline "#9b7bd6"
  }
}

mobile {
  width 100%
}

# Studio terminal appearance.
terminal-background "#171421"
terminal-color "#ffffff"
terminal-font "Nunito"
terminal-size 14

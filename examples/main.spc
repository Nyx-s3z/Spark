# main.spc
# Appearance
theme "dark"
background "#171421"
color "#ffffff"
font "Nunito"

# Select a component and customize it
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

# Background images use a URL
# background-image "https://example.com/background.png"

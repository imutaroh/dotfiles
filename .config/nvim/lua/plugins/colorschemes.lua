-- テーマ（tokyonight-storm）。既定の指定は astroui.lua
--
-- すべて透過背景設定で、Ghostty の壁紙が透けるようにしてある。
return {
  -- 🌃 Tokyo Night (storm variant)
  {
    "folke/tokyonight.nvim",
    lazy = false,
    priority = 1000,
    config = function()
      require("tokyonight").setup {
        style = "storm",
        transparent = true,
        styles = {
          comments = { italic = true },
          keywords = { italic = false },
          sidebars = "transparent",
          floats = "transparent",
        },
      }
    end,
  },

}

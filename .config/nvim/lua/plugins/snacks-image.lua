-- snacks.image（画像ファイルの表示と、markdown 内の画像のインライン表示）を切る
--
-- このファイルを消すだけでは切れない。AstroNvim の既定（astronvim/plugins/snacks.lua）が
-- opts.image = { doc = { enabled = false } } を置き、snacks は opts にキーがあるモジュールを
-- enabled 未指定なら有効として扱うので、画像ファイルを開いたときの表示が残る。
return {
  "folke/snacks.nvim",
  opts = {
    image = { enabled = false },
  },
}

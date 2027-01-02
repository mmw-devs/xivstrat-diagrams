// 在 Windows Release 构建下隐藏多余的控制台窗口。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    xivstrat_diagrams_lite_lib::run();
}

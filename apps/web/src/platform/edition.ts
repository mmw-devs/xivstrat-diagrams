/**
 * 编译期模式开关。
 * Vite 构建 Lite 模式时通过 define 注入 true，支持 Rollup 静态摇树；
 * 在 node --import tsx --test 等未定义全局常量的环境下安全回退为 false。
 */
export const IS_LITE: boolean =
  typeof __XIVSTRAT_LITE__ !== "undefined" ? __XIVSTRAT_LITE__ : false;

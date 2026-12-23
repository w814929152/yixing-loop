# 《遗星回路》Colab Krea-2 Turbo 工作流模板

这 3 份 ComfyUI API JSON 基于 `ai-image-studio` 的 `krea2_standard_api.json`，仅使用原生节点与以下 3 个核心权重（无需安装 RMBG 等自定义节点）：

- `Krea-2/krea2_turbo_int8_convrot.safetensors`
- `Krea-2/qwen3vl_4b_fp8_scaled.safetensors`
- `Qwen/qwen_image_vae.safetensors`

> 若你的 Colab 实际将权重放在 `models/` 根目录而无 `Krea-2/`、`Qwen/` 子目录，请在导入后或提交前改为 ComfyUI `/object_info/` 返回的确切文件名。

## 文件说明

| 文件 | 用途 | 默认尺寸 | 保存前缀 |
| --- | --- | --- | --- |
| `yixing_sprite_api.json` | 敌人 / 泰坦部件 / 武器平台 / 装饰（纯白底，本机去底） | `1024×1024` | `Yixing-Sprite` |
| `yixing_icon_api.json` | 芯片 / 奇物 / 供能图标（1:1 单图或拼板，本机去底缩放） | `1024×1024` | `Yixing-Icon` |
| `yixing_bg_api.json` | 三章远景 / 氛围大图 | `1488×832` | `Yixing-BG` |

## 导入 `ai-image-studio` 时的 `node_mapping`

3 份模板节点 ID 完全一致，导入管理页后核对如下字段即可：

```json
{
  "prompt_node_id": "4",
  "prompt_field": "text",
  "negative_prompt_node_id": "5",
  "width_node_id": "6",
  "height_node_id": "6",
  "seed_node_id": "7",
  "seed_field": "seed",
  "save_node_id": "9"
}
```

## 后处理建议

- `yixing_sprite_api.json` / `yixing_icon_api.json` 输出的是**纯白底 PNG**，拉回本地后复用本项目「四隅 BFS 去白底 → 裁边留白 → 最近邻降采样到目标像素尺寸 → Base64 Data URL 内联」流程，避免引入运行时 `fetch`，保证 `npm run offline` 离线单文件可用。
- Krea-2 Turbo 在 `cfg: 1`、`steps: 8`、`euler` + `simple` 下工作正常；默认留空负向提示词即可。

# 公网发布说明

平台是纯静态站点，`index.html` 在根目录，`data/bundle.js` 已内嵌数据，不需要构建、不需要后端。

现成的部署包：`C:\Users\。\Desktop\experiment4\project_site.zip`（272 KB，解压后 `index.html` 在最外层）。

---

## 方案 A：Netlify Drop（最快，推荐）

1. 打开 <https://app.netlify.com/drop>
2. 把 `project_site.zip` 直接拖到页面，或把 `project` 文件夹拖进去。
3. 等 10—30 秒，会得到一个 `https://随机名.netlify.app` 的公开链接。
4. 如果提示登录，用邮箱/GitHub 登录一次即可；站点本身不需要构建配置。
5. 以后更新：重新拖一次，或在该站点的 Deploys 里拖新包。

优点：不用 Git、不用命令行，链接干净、永久。  
注意：免费额度足够课程演示；不要上传隐私数据（本项目没有）。

---

## 方案 B：GitHub Pages（课程文档指定方式）

1. 在 GitHub 新建 Public 仓库，例如 `yellow-river-museums`。
2. 把 `project_site.zip` 解压，把里面的 `index.html`、`styles.css`、`app.js`、`data/`、`tools/` 等**上传到仓库根目录**（不是再套一层 `project/`）。
3. 仓库 Settings → Pages：
   - Source 选 `Deploy from a branch`
   - Branch 选 `main`，目录选 `/ (root)`
   - Save
4. 等 1—2 分钟，链接是：

```
https://你的用户名.github.io/yellow-river-museums/
```

5. 更新：改文件后提交到 `main`，Pages 会自动重新部署。

---

## 方案 C：临时隧道（仅演示，不写进提交材料）

当前会话里已经有一个 localtunnel 临时链接，但它依赖本机进程，关闭会话/电脑后会失效，不适合作为最终链接。

如果临时链接出现 “You are about to visit” 页面，按页面提示输入它显示的 IP（当前为 `123.139.10.131`）即可继续。

---

## 提交前检查

- [ ] 打开公网链接，首页能显示地图和 45 个点位。
- [ ] `#/calendar` 能选馆、切月份、看日历。
- [ ] `#/crowding` 能看同省/同类馆排名。
- [ ] `#/museum/26` 能打开陕历博详情。
- [ ] `#/about` 能看来源表和字段字典。
- [ ] 手机打开不横向溢出；日历表可横向滚动。

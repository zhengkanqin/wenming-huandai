# 部署与备份

[返回首页](../README.md) | [接入游戏主机](../cct/README.md)

## 运行目录

使用 Node.js 24。在源码目录执行 `npm ci` 和 `npm run build`，把生成的 `build/Server/` 复制到目标机。目录包含网页、服务端、Lua 脚本及运行依赖，可以直接执行 `node server.mjs`。也可以直接从源码运行 `npm ci --omit=dev` 和 `npm start`。

程序监听 `127.0.0.1:31021`。正式环境采用单实例运行，前面放一个 HTTPS 反向代理。网页、接口和事件流使用同一个域名，部署在域名根目录。

| 配置 | 用途 |
| --- | --- |
| `NODE_ENV` | 正式服务设为 `production` |
| `PUBLIC_ORIGIN` | 浏览器访问的 HTTPS 站点，如 `https://belt.example.org`，保留非默认端口，末尾省略斜杠 |
| `DATA_DIR` | 独立的持久化目录，默认在程序目录的 `data/`。本地试用和正式服务各用一个目录 |
| `PORT` | 本机监听端口，默认 `31021` |
| `INITIAL_ADMIN_PASSWORD_FILE` | 首次创建 `admin` 时读取的单行密码文件，12 到 128 个字符 |
| `INITIAL_ADMIN_PASSWORD` | 通过环境变量传入初始密码，与密码文件二选一 |
| `GATEWAY_ORIGIN` | 游戏电脑访问的 HTTPS 地址，默认使用 `PUBLIC_ORIGIN` |
| `ITEM_ATLAS_DIR` | 物品图集所在目录，默认是程序目录下的 `data/item-icons/` |

## 首次启动

以下示例使用 Bash。先把 `belt.example.org` 换成你的域名，并在服务运行账号下进入程序目录。密码输入时会隐藏。

```bash
export NODE_ENV=production
export PUBLIC_ORIGIN=https://belt.example.org
export DATA_DIR="$HOME/.local/share/wenming-huandai"
read -rsp '设置 admin 初始密码（至少 12 个字符）' INITIAL_ADMIN_PASSWORD
echo
export INITIAL_ADMIN_PASSWORD
node server.mjs
```

首次登录后，服务重启只需保留站点、数据目录和端口等常规配置。初始密码只在创建管理员时读取。退出前台进程后可执行 `unset INITIAL_ADMIN_PASSWORD`。使用服务管理器时，也可以在首次启动前设置 `INITIAL_ADMIN_PASSWORD_FILE`，将密码文件存放在程序目录外并限制为服务账号可读。

## 反向代理

若使用 Caddy，可以把下面的站点加入 Caddyfile。应用只监听本机，代理与应用需能通过此地址互通。

```caddyfile
belt.example.org {
    reverse_proxy 127.0.0.1:31021
}
```

使用已有代理时，保留原始 `Host`、`Origin` 和 `Authorization`，让 `/api/events` 的事件流及时送达浏览器。若同步地图或上传资源时出现 `413`，检查代理的请求体大小限制。

浏览器打开 `https://belt.example.org/api/health` 可查看当前版本。然后登录站点，新建项目并刷新，确认内容保留。接入游戏时，再从主机管理页下载安装脚本。若改变游戏端访问域名，应同步更新已有电脑的连接地址。

## 登录与会话

登录成功后，浏览器保存 HttpOnly Cookie，服务器在 SQLite 的 `web_sessions` 表中保存凭据摘要、账号、到期时间和校验信息。普通登录有效期为 24 小时，勾选「保持登录 30 天」后为 30 天。有效期从登录时算起，重启、刷新和后台同步都保留原截止时间。

首次从旧版本升级时，玩家需要重新登录一次。后续升级保留原数据目录即可恢复有效会话。反向代理需透传 `Cookie` 和 `Set-Cookie`。退出会注销当前浏览器的登录，自己修改密码会注销其他设备，管理员重置密码会注销该用户的所有设备。

## 图片缓存

浏览器最多缓存一年的头像、项目图片、物品图集和地图瓦片。更新后改动的图片会使用新地址。站点背景和图标的地址带有内容版本号，页面与样式表会在访问时检查更新。

自定义频道封面和资源区图片预览每次打开都会校验权限。文件未变时，服务端返回 `304`，浏览器复用已有图片。普通附件下载沿用 `no-store`。

反向代理应保留查询参数，并透传 `Cache-Control`、`Vary`、`ETag` 和 `If-None-Match`。请勿为 `/api/` 统一开启共享缓存。

## 数据迁移与升级

1. 记录当前版本和 `DATA_DIR` 的实际路径，停止旧服务。
2. 备份整个 `DATA_DIR`，包括 `pocket.sqlite`、存在的 SQLite 附属文件、`gateways.json` 和上传内容。服务器端另设的物品图集目录可单独备份或重新生成。
3. 在新目录展开新版程序，使用相同的数据路径和站点配置启动。每个数据目录只运行一个进程。
4. 检查项目、文件下载、主机上线与信道读取。需要回退时，停止新版，恢复升级前的数据副本和对应版本程序。

从历史备份恢复数据会同时恢复当时的登录记录。若需强制所有人重新登录，在服务停止时清空备份恢复后的 `web_sessions` 表，再启动服务。

## 物品图集

在持有游戏客户端资源的电脑上，从源码目录运行以下命令。参数指向 `.minecraft/versions/` 下的实例目录，其中应有同名的 `.jar`、`.json` 和 `mods/`。

```sh
npm ci
npm run atlas -- "/path/to/.minecraft/versions/example"
```

生成工具会读取客户端、模组、语言文件和已启用的资源包，输出 `data/item-icons/catalog.json` 与分片 PNG。把整个 `item-icons/` 放到服务端的 `ITEM_ATLAS_DIR`，然后重启服务。缺少图标的物品可在生成前通过 `data/item-overrides/<命名空间>/<物品路径>.png` 补充。

## 地图

可以先放置地图模块，再从「同步底图」选择客户端的 `xaero/world-map/<世界目录>`。按选择器提示依次定位 `xaero` 和目标世界。后续同步会比对已上传的区域，只提交新增或变化的内容。

## 发布范围

运行目录、地图、物品图集、玩家资料、数据库备份和下载的主机安装脚本都保存在仓库之外。提交问题时，请用示例数据复现，隐藏安装凭据、会话信息和私人地址。

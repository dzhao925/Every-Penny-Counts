# 有数 · Every Penny Counts

[![make.fun 家庭预算网站比赛](https://make.fun/badge/best-household-budget-site-20261126-1457.svg)](https://make.fun/bounty/best-household-budget-site-20261126-1457?utm_source=github&utm_medium=readme&utm_campaign=best-household-budget-site-20261126-1457)
[![比赛排名](https://make.fun/badge/best-household-budget-site-20261126-1457/dzhao925/Every-Penny-Counts/rank.svg)](https://make.fun/bounty/best-household-budget-site-20261126-1457/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-household-budget-site-20261126-1457)
[![比赛奖励](https://make.fun/badge/best-household-budget-site-20261126-1457/dzhao925/Every-Penny-Counts/reward.svg)](https://make.fun/bounty/best-household-budget-site-20261126-1457?utm_source=github&utm_medium=readme&utm_campaign=best-household-budget-site-20261126-1457)

每一笔，都算数。一本离线家庭账本，可按月记账、制作下一年的预算、回顾全年开销，并在固定项目到期时手动确认入账。

## 打开账本

用 Edge 或 Chrome 打开 `app/index.html`。解压或复制时保留整个 `app/` 目录。初次打开会显示演示账本。首次记账时可以选择创建个人账本，或明确选择继续编辑演示数据。创建个人账本需要再次确认。

- 在任意页面点「记一笔」。在「收支记录」页选一笔来修改或删除，按月查看，并用起止日期、收支类型和分类缩小范围。
- 「总览」的收支结余等于当月收入减净支出。银行余额以账户为准。小票的预算余量等于预算总额减净支出，包含没设预算的分类。小票上的提示可直接打开超支或未设预算的信封。
- 打开原支出，点「登记退款」可录一笔或多笔退款，合计限于原支出金额。原支出和退款可互相查看。退款在**到账月份**冲减原分类净支出、恢复预算余量。12 月买衣服花了 300 元，次年 1 月退回 200 元，12 月仍记 300 元支出，1 月该分类记 −200 元净支出。工资等普通收入和旧版「退款返现」仍按收入统计。
- 「预算信封」里点开分类即可调整额度，也可沿用上月额度。「管理分类」可新增收入和支出分类、更换名称、图标或颜色，以及停用或恢复。重命名会更新历史记录显示的分类名称，分类 ID 和原始收支保持一致。停用分类仍可用于筛选历史记录。
- 「趋势」和「预算信封」都提供月度与年度视图。年度收支可查看 12 个月、支出排名、占比和预算差额。点击某个月可查看该月记录。
- 制定年度预算时，先选年份，再选月份和信封。草案可参考上年同月净支出或预算，预览后可只补空白额度，也可确认后替换该年预算。年度与月度共用同一份分类额度。从年度预算扣除全年净支出（含当月）后，才是剩余月份可用额度。参考月均包含当前月，按整数分向下取整。全年已超支时显示超支金额。
- 在「预算信封」切到「储备信封」，可设开始月份、目标日、目标金额、每月预留及关联分类。月初累加计划额度，未用部分跨月和跨年结转。更改月预留、暂停和结束从下一月生效，尚未开始的计划最早从开始月生效。用同分类的真实支出时可选择全部或部分使用。关联退款优先恢复原先使用的储备，最多恢复到原使用金额。同一天先验证使用，再计入退款返还。预留金额属于计划额度，实际支出只记一次。
- 新储备默认「达标后停止」。可用额度首次够到目标时，月初预留只补足差额；到账退款也可以使计划达标。之后即使动用储备也会继续停存。选择「继续积累」可用于长期备用金。修改达标方式或月预留只影响生效月及以后。没有关联支出的储备可在信封内确认删除，有关联支出的可结束并保留历史。
- 从「收支记录」打开「周期收支」，可设每月、每季度或每年重复。短月使用月末。项目在到期日入账，须逐笔确认。跳过或删除已确认生成的记录后，同一期仍视为已处理，避免重复入账。恢复停用规则会重新提示自开始日期起尚未处理的项目，后续月份的计划支出单列供参考。

## 备份与迁移

金额按整数分保存。支持 v1 至 v4 的标准 JSON 备份。读取旧账本时保留原始存储，首次成功保存才写入 v4。v1 保留内置分类、收支及预算，v2 另保留自定义分类和周期记录，v3 的退款和储备关联原样继承。旧储备采用「继续积累」。v4 在预留费率记录上保存带生效月份的达标设置。

导入先校验结构、日期、金额、关联关系及各笔支出当日的储备额度，再由用户确认整本替换。取消、校验失败或存储写满时保留原账本。页面发现损坏数据时，可到「数据」下载原始内容，再导入有效备份。多个页面写入同一本账时会依次核对已保存的版本；过期表单会显示冲突，可以复制已填内容后重新操作。

数据保存在当前浏览器的本地存储。换浏览器、设备或文件位置前可从「数据」导出 JSON；清除浏览器站点数据也会影响本地存储。若页面提示为临时账本，关闭前请导出。

## 测试与截图

```powershell
node --test tests/ledger.test.cjs
# 浏览器回归需要 Playwright Core。可用下面的变量指向测试工具与浏览器。
$env:YOUSHU_PLAYWRIGHT = '<Playwright Core 模块路径>'
$env:YOUSHU_BROWSER = '<浏览器 exe 路径>'
node tests/browser.cjs
node tests/screenshots.cjs
```

`tests/screenshots.cjs` 在独立的离线浏览器环境里，通过正常界面建立同一套虚构账本，重新拍摄 `screenshots/` 下的四张图片，并检查五种宽度。可设置 `YOUSHU_SCREENSHOTS` 指定输出目录。[最终审计与复算记录](AUDIT.md)

## 本地生成评审文件

需要 Node.js 22.18 或更新版本。从项目根目录在 PowerShell 运行以下命令。入口会复制 `app/` 与 `screenshots/`，并用官方库生成 `out/dossier.json`。

```powershell
$env:MAKEFUN_OUTPUT_DIR = 'out'
node main.ts
```

重复生成可使用相同的输出目录。如果旧输出含有已从源码移除的文件，程序会指出该文件并提示使用新的输出目录，避免把旧版代码或截图带入评审。

比赛截止为北京时间 2026 年 11 月 29 日 22:57。正式提交时指定参赛 commit，并附上实际开发会话。工作树预检与服务端正式接收、评分分别进行。[比赛页面](https://make.fun/bounty/best-household-budget-site-20261126-1457) · [官方提交规则](https://make.fun/api/competitions/best-household-budget-site-20261126-1457/requirements)

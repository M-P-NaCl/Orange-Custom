import { useEffect, useRef, useState } from 'react';
import { nodeDefinitions, objectProperties } from '../shared/graph/registry';
import { objectLabels, typeLabel, type ObjectKind } from '../shared/graph/types';
import { t } from '../shared/text';

export function GraphGuide({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), [search, setSearch] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="content-details" ref={dialog} onClose={close} aria-label={t('workshop.s240')}><header><h2>能力节点指南</h2><button onClick={close}>关闭指南</button></header>
    <h3>从对象开始</h3><p>新建事件图，从入口或「上下文对象」取得拥有者、事件和对局。拖出对象端口，可以查找它的属性、关系与操作。卡片实例表示一张实际的牌，卡片定义表示作品；储备实例与定义同样分开。</p>
    <h3>节点目录与说明</h3><p>节点按用途收纳到二级文件夹，点击目录展开；搜索名称、目录或用途时自动展开匹配项。右键菜单采用相同分类。选择节点后，右侧显示用途、求值方式及端口说明，便捷功能节点另有示例和边界规则。</p>
    <h3>两种连线</h3><p>菱形端口和棕色执行线决定操作顺序，圆形端口和绿色数据线提供参数。随机数、掷骰、玩家选择都需要执行线；一次执行的结果可连接多个输入。纯查询在每个消费步骤重新读取状态，需要固定某一时刻的值时使用「保存值」。</p>
    <h3>流程、类型与复用</h3><p>条件分支的两条路径完成后执行「然后」。循环体完成后自动进入下一次循环；「条件循环」的检查前路径每次都执行。执行线不能任意回连。对象转换可能为空，可用「仅在值存在时执行」走有值分支，或使用「取出可选值（为空时报错）」；可选输出连接必填输入时自动插入取值节点。类型化变量、结构字段和子图参数都能在左侧管理。计算子图只读，执行子图可修改状态；两者都不能递归。</p>
    <h3>草稿与调试</h3><p>未完成的图自动保存在当前浏览器的本机草稿库，重新打开作品时恢复；只有检查通过的版本可保存为有效作品或进入对局。测试台使用固定种子，执行轨迹显示节点输入输出、变量和子图调用路径。上一步、下一步是轨迹回放，不会再次修改模拟状态。</p>
    <h3>状态修改与常驻效果</h3><p>伤害触发受伤事件，治疗受生命上限约束；直接调整生命遵循既有游戏规则。抽牌与取牌的事件不同，指定手牌操作作用于实际持有者。常驻图只输出属性修正，不能掷骰、选择或修改状态；其属性查询使用常驻修正前的值。所有流程和列表操作都受 10,000 步预算约束。</p>
    <h3>操作快捷键</h3><p>Ctrl+C / Ctrl+V 复制粘贴，Ctrl+Z 撤销，Ctrl+Shift+Z 重做，Delete 删除。右键空白处添加节点；双击子图调用进入子图；选择多个节点可提取子图、建立分组或局部自动布局。旧作迁移节点保留原求值顺序，可继续编辑参数与连线。</p>
    <input aria-label={t('workshop.s241')} placeholder={t('workshop.s242')} value={search} onChange={e => setSearch(e.target.value)} />
    <h3>节点目录</h3>{nodeDefinitions.filter(n => `${n.label} ${n.category} ${n.description}`.includes(search)).map(n => <p key={n.type}><strong>{n.label}</strong> · {n.category}<br />{n.description}{n.help && <><br />示例：{n.help.example}<br />{n.help.notes.join('；')}</>}</p>)}
    <h3>对象属性目录</h3>{Object.entries(objectProperties).map(([kind, fields]) => <section key={kind}><h4>{objectLabels[kind as ObjectKind]}</h4><ul>{fields.filter(p => `${objectLabels[kind as ObjectKind]} ${p.label}`.includes(search)).map(p => <li key={p.id}>{p.label}：{typeLabel(p.type)}</li>)}</ul></section>)}
  </dialog>;
}

# 参考与复用

- **TripStar-Java**：https://github.com/LeeFly-cn/TripStar-Java 。本工程的旅游阶段划分和工具接入参考该项目，`resource-service/src/main/resources/xhs_sign/` 内四个 `xhs_*.js` 文件按原样复制；`runner.cjs` 和 Java 客户端为当前工程的适配实现。保留原 GPL-2.0 许可证于根目录 `LICENSE`。
- **JChatMind**：https://github.com/youngyangyang04/JChatMind 。显式模型/工具循环参考其 Think/Execute 思路；当前实现针对旅行角色、结构化返回和任务事件重新组织。原 MIT 许可证保留于 `licenses/JChatMind-MIT.txt`。原教程与用户练习工程未改动。
- 未复制原项目的 API Key、Cookie、数据库密码、用户数据和前端界面。第三方服务能力需使用用户自己的本机配置验证。
- 本地参考提交：TripStar-Java `952b5ed2c4fc5a77eb2ee983d275d51c285ac197`；JChatMind `418fa0c566d794cca2990dd8d8858c0132e6e9b9`。引用与代码复用不代表原作者对本课程项目提供支持或验证。
- 双入口DTO、城市停留/天数/交通住宿默认值、指定笔记理解字段和缺项判断参考/改编自TripStar的对应领域类，详见`docs/TripStar业务契约对照.md`。服务拆分、持久化任务、版本确认与显式工具循环由本工程组织。

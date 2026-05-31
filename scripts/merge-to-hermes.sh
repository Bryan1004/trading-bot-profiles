#!/bin/bash
#
# 将 main 分支合并到 hermes 分支并推送到远程
#
# 用法: ./scripts/merge-to-hermes.sh
#

set -e

# 颜色
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}  合并 main → hermes 并推送到远程${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""

# 检查是否在 git 仓库中
if ! git rev-parse --is-inside-work-tree > /dev/null 2>&1; then
  echo -e "${RED}错误: 当前目录不是 git 仓库${NC}"
  exit 1
fi

# 检查工作区是否干净
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo -e "${RED}错误: 工作区有未提交的修改，请先提交或暂存${NC}"
  echo ""
  git status --short
  echo ""
  read -p "是否要 stash 暂存修改后继续？(y/N): " stash_choice
  if [[ "$stash_choice" == "y" || "$stash_choice" == "Y" ]]; then
    git stash push -m "merge-to-hermes: auto stash $(date '+%Y-%m-%d %H:%M:%S')"
    STASHED=true
    echo -e "${GREEN}已暂存修改${NC}"
  else
    echo "已取消操作"
    exit 1
  fi
fi

# 记住当前分支
CURRENT_BRANCH=$(git branch --show-current)
echo -e "当前分支: ${GREEN}${CURRENT_BRANCH}${NC}"
echo ""

# 确保 main 是最新的
echo -e "${YELLOW}[1/5] 拉取 main 最新代码...${NC}"
git checkout main
git pull origin main
echo ""

# 切换到 hermes 分支
echo -e "${YELLOW}[2/5] 切换到 hermes 分支...${NC}"
if git show-ref --verify --quiet refs/heads/hermes; then
  git checkout hermes
else
  # 如果本地没有 hermes 分支，从远程拉取
  echo -e "本地无 hermes 分支，从远程拉取..."
  git fetch origin hermes
  git checkout -b hermes origin/hermes
fi
echo ""

# 拉取 hermes 最新
echo -e "${YELLOW}[3/5] 拉取 hermes 最新代码...${NC}"
git pull origin hermes
echo ""

# 合并 main 到 hermes
echo -e "${YELLOW}[4/5] 合并 main → hermes...${NC}"
if git merge main --no-edit; then
  echo -e "${GREEN}合并成功！${NC}"
else
  echo -e "${RED}合并冲突！请手动解决冲突后运行:${NC}"
  echo "  git add ."
  echo "  git merge --continue"
  echo "  git push origin hermes"
  echo ""
  echo -e "解决完冲突后切回原分支: git checkout ${CURRENT_BRANCH}"
  exit 1
fi
echo ""

# 推送到远程
echo -e "${YELLOW}[5/5] 推送 hermes 到远程...${NC}"
git push origin hermes
echo -e "${GREEN}推送成功！${NC}"
echo ""

# 切回原来的分支
echo -e "切回原分支: ${GREEN}${CURRENT_BRANCH}${NC}"
git checkout "$CURRENT_BRANCH"

# 如果之前做了 stash，恢复
if [[ "$STASHED" == "true" ]]; then
  echo -e "${YELLOW}恢复暂存的修改...${NC}"
  git stash pop
  echo -e "${GREEN}已恢复${NC}"
fi

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  完成! hermes 分支已更新并推送${NC}"
echo -e "${GREEN}========================================${NC}"

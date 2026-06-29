// ── Supabase ──
var SUPABASE_URL = 'https://nptgixzcryfujcscwhhg.supabase.co';
var SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5wdGdpeHpjcnlmdWpjc2N3aGhnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI2NTE1MDMsImV4cCI6MjA5ODIyNzUwM30.vzgNxDJJa3QhOnULev_6pmgRM1wIvplC5rdMBtGcNoA';
var CARDS = [];

function loadCards(cb){
  var xhr = new XMLHttpRequest();
  xhr.open('GET', SUPABASE_URL + '/rest/v1/cards?order=id.asc');
  xhr.setRequestHeader('apikey', SUPABASE_KEY);
  xhr.setRequestHeader('Authorization', 'Bearer ' + SUPABASE_KEY);
  xhr.onload = function(){
    if(xhr.status === 200){
      var rows = JSON.parse(xhr.responseText);
      CARDS = rows.map(function(r){
        return {
          id: String(r.id),
          ch: r.channel,
          t: r.title,
          s: r.summary,
          d: r.detail,
          bk: r.source_book,
          au: r.source_author,
          rt: r.read_time_seconds
        };
      });
    }
    if(cb) cb();
  };
  xhr.onerror = function(){ if(cb) cb(); };
  xhr.send();
}

// ── State ──
var channel = 'tech';
var index = 0;
var favs = JSON.parse(localStorage.getItem('wf_favs') || '[]');
var detailId = null;
var touchStartY = 0;
var longPressTimer = null;

function byChannel(){ return CARDS.filter(function(c){ return c.ch === channel; }); }
function findCard(id){ for(var i = 0; i < CARDS.length; i++){ if(CARDS[i].id === id) return CARDS[i]; } return null; }
function isFav(id){ return favs.indexOf(id) !== -1; }
function toggleFav(id){
  var i = favs.indexOf(id);
  if(i === -1){ favs.push(id); } else { favs.splice(i, 1); }
  localStorage.setItem('wf_favs', JSON.stringify(favs));
}
function go(id){
  var ss = document.querySelectorAll('.screen');
  for(var i = 0; i < ss.length; i++) ss[i].classList.remove('active');
  document.getElementById(id).classList.add('active');
}
function toast(msg){
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(t._t);
  t._t = setTimeout(function(){ t.classList.remove('visible'); }, 2000);
}

// ── Flow ──
setTimeout(function(){ go('login'); }, 2000);

document.getElementById('loginBtn').addEventListener('click', function(){
  if(CARDS.length === 0){
    loadCards(function(){
      go('feed');
      renderFeed();
    });
  } else {
    go('feed');
    renderFeed();
  }
});

// ── Feed ──
function renderFeed(){
  var strip = document.getElementById('cardStrip');
  strip.innerHTML = '';
  var pool = byChannel();
  if(pool.length === 0){
    strip.innerHTML = '<div style="text-align:center;padding:120px 0;color:#9CA3AF;font-size:14px">加载中…</div>';
    return;
  }
  if(index >= pool.length) index = 0;

  // build all cards for this channel
  for(var i = 0; i < pool.length; i++){
    var c = pool[i];
    var el = document.createElement('div');
    el.className = 'card-card';
    el.setAttribute('data-id', c.id);
    el.innerHTML =
      '<div class="card-header">' +
        '<span class="tag ' + c.ch + '">' + (c.ch === 'tech' ? 'Tech' : 'Business') + '</span>' +
        '<span class="read-time">- ' + c.rt + 's</span>' +
      '</div>' +
      '<h2>' + c.t + '</h2>' +
      '<p class="summary">' + c.s + '</p>' +
      '<p class="source">- ' + c.bk + '</p>';
    // events
    el.addEventListener('click', function(e){
      openDetail(this.getAttribute('data-id'));
    });
    el.addEventListener('touchstart', function(e){
      touchStartY = e.touches[0].clientY;
      clearTimeout(longPressTimer);
      var self = this;
      longPressTimer = setTimeout(function(){
        toggleFav(self.getAttribute('data-id'));
        toast('已收藏');
      }, 600);
    }, {passive: false});
    el.addEventListener('touchmove', function(e){
      if(Math.abs(e.touches[0].clientY - touchStartY) > 10)
        clearTimeout(longPressTimer);
    }, {passive: false});
    el.addEventListener('touchend', function(e){
      clearTimeout(longPressTimer);
      var dy = e.changedTouches[0].clientY - touchStartY;
      if(dy < -50){ swipeUp(); }
      else if(dy > 50){ swipeDown(); }
    });
    strip.appendChild(el);
  }

  // position scroll to current index
  var firstCard = strip.querySelector('.card-card');
  if(firstCard){
    var step = firstCard.offsetHeight + 12;
    strip.style.transition = 'none';
    strip.style.transform = 'translateY(-' + (index * step) + 'px)';
  }
  document.getElementById('swipeHint').style.display = 'block';
}

function swipeUp(){
  var pool = byChannel();
  if(index >= pool.length - 1) return;
  index++;
  slideTo(index);
}

function swipeDown(){
  if(index <= 0) return;
  index--;
  slideTo(index);
}

function slideTo(i){
  var strip = document.getElementById('cardStrip');
  var firstCard = strip.querySelector('.card-card');
  if(!firstCard) return;
  var step = firstCard.offsetHeight + 12;
  strip.style.transition = 'transform .4s cubic-bezier(.25,.46,.45,.94)';
  strip.style.transform = 'translateY(-' + (i * step) + 'px)';
}

// ── Detail ──
function openDetail(id){
  detailId = id;
  var c = findCard(id);
  if(!c) return;
  document.getElementById('detailFavBtn').textContent = isFav(id) ? 'x' : 'x';
  document.getElementById('detailBody').innerHTML =
    '<div class="chips">' +
      '<span class="tag ' + c.ch + '">' + (c.ch === 'tech' ? 'Tech' : 'Business') + '</span>' +
      '<span class="read-time">- ' + c.rt + 's</span>' +
    '</div>' +
    '<h2>' + c.t + '</h2>' +
    '<div class="text">' + c.d + '</div>' +
    '<div class="detail-source">' +
      '<p>- ' + c.bk + '</p>' +
      '<p>- ' + c.au + '</p>' +
    '</div>';
  go('detail');
}

document.getElementById('detailBack').addEventListener('click', function(){
  go('feed');
});

document.getElementById('detailFavBtn').addEventListener('click', function(){
  if(!detailId) return;
  toggleFav(detailId);
  document.getElementById('detailFavBtn').textContent = isFav(detailId) ? 'x' : 'x';
});

// ── Favorites ──
function showFavs(){
  var list = document.getElementById('favList');
  var empty = document.getElementById('favEmpty');
  var all = CARDS.filter(function(c){ return isFav(c.id); });

  if(all.length === 0){
    list.style.display = 'none';
    empty.style.display = 'flex';
  } else {
    list.style.display = 'block';
    empty.style.display = 'none';
    var h = '';
    for(var i = 0; i < all.length; i++){
      var c = all[i];
      h +=
        '<div class="fav-row" data-fid="' + c.id + '">' +
          '<div class="card-header">' +
            '<span class="tag ' + c.ch + '">' + (c.ch === 'tech' ? 'Tech' : 'Business') + '</span>' +
            '<span class="read-time">- ' + c.rt + 's</span>' +
          '</div>' +
          '<h3>' + c.t + '</h3>' +
          '<p class="preview">' + c.s.slice(0, 60) + '</p>' +
          '<div class="star">x</div>' +
        '</div>';
    }
    list.innerHTML = h;
    var rows = list.querySelectorAll('.fav-row');
    for(var j = 0; j < rows.length; j++){
      rows[j].addEventListener('click', function(){
        openDetail(this.getAttribute('data-fid'));
      });
    }
  }
}

document.getElementById('goFavBtn').addEventListener('click', function(){
  go('favorites');
  showFavs();
});

document.getElementById('favBack').addEventListener('click', function(){
  go('feed');
  renderFeed();
});

document.getElementById('goFeedFromEmpty').addEventListener('click', function(){
  go('feed');
  renderFeed();
});

// ── Channel ──
document.getElementById('channelBtn').addEventListener('click', function(){
  document.getElementById('dropdown').classList.toggle('open');
});

var ddItems = document.querySelectorAll('#dropdown div');
for(var i = 0; i < ddItems.length; i++){
  ddItems[i].addEventListener('click', function(){
    channel = this.getAttribute('data-ch');
    index = 0;
    document.getElementById('channelBtn').textContent = (channel === 'tech' ? 'Tech' : 'Business') + ' -';
    var its = document.querySelectorAll('#dropdown div');
    for(var k = 0; k < its.length; k++) its[k].classList.remove('on');
    this.classList.add('on');
    document.getElementById('dropdown').classList.remove('open');
    renderFeed();
  });
}

// ── Keyboard ──
document.addEventListener('keydown', function(e){
  if(e.key === 'ArrowUp') swipeUp();
  if(e.key === 'ArrowDown') swipeDown();
  if(e.key === 't'){ channel = 'tech'; index = 0; renderFeed(); }
  if(e.key === 'b'){ channel = 'business'; index = 0; renderFeed(); }
  if(e.key === 'f'){ go('favorites'); showFavs(); }
  if(e.key === 'Escape'){ go('feed'); renderFeed(); }
});
</script>
</body>
</html>

// Copyright IBM Corp. 2013,2019. All Rights Reserved.
// Node module: loopback-connector-postgresql
// This file is licensed under the Artistic License 2.0.
// License text available at https://opensource.org/licenses/Artistic-2.0

'use strict';
const juggler = require('loopback-datasource-juggler');
const CreateDS = juggler.DataSource;
const sinon = require('sinon');

require('./init');
const async = require('async');
const should = require('should');

let Post, Expense, db, created, PostWithDate;

describe('lazyConnect', function() {
  it('should skip connect phase (lazyConnect = true)', function(done) {
    const dsConfig = {
      host: '127.0.0.1',
      port: 4,
      lazyConnect: true,
      debug: false,
    };
    const ds = getDS(dsConfig);

    const errTimeout = setTimeout(function() {
      done();
    }, 2000);
    ds.on('error', function(err) {
      clearTimeout(errTimeout);
      done(err);
    });
  });

  it('should report connection error (lazyConnect = false)', function(done) {
    const dsConfig = {
      host: '127.0.0.1',
      port: 4,
      lazyConnect: false,
      debug: false,
    };
    const ds = getDS(dsConfig);

    ds.on('error', function(err) {
      err.message.should.containEql('ECONNREFUSED');
      done();
    });
  });
});

function getDS(config) {
  const db = new CreateDS(require('../'), config);
  return db;
}

describe('postgresql connector', function() {
  before(function() {
    db = global.getDataSource();

    Post = db.define('PostWithBoolean', {
      // Use a different property name for id than the column in DB
      // to test 'name' setting in id column
      idCol: {
        type: 'string',
        name: 'id',
        id: true,
        required: false,
        generated: true,
      },
      title: {type: String, length: 255, index: true},
      content: {type: String},
      loc: 'GeoPoint',
      created: Date,
      approved: Boolean,
      tags: {
        type: ['string'],
      },
      categories: {
        type: ['string'],
        postgresql: {
          dataType: 'varchar[]',
        },
      },
    }, {allowExtendedOperators: true});
    created = new Date();
  });

  after(function(done) {
    Post.destroyAll(done);
  });

  describe('Explicit datatype', function() {
    before(function(done) {
      db = global.getDataSource();

      Expense = db.define('Expense', {
        id: {
          type: Number,
          id: true,
          required: true,
          postgresql: {
            dataType: 'NUMERIC',
            dataPrecision: 3,
          },
        },
        description: {
          type: String,
        },
        amount: {
          type: Number,
          required: true,
          postgresql: {
            dataType: 'DECIMAL',
            dataPrecision: 10,
            dataScale: 2,
          },
        },
      });
      db.automigrate(done);
    });

    it('create instance with explicit datatype', function(done) {
      Expense.create(data, function(err, result) {
        should.not.exist(err);
        should.exist(result);
        should.equal(result.length, data.length);
        done();
      });
    });

    it('find instance with a decimal datatype', function(done) {
      Expense.find({where: {amount: 159.99}}, function(err, result) {
        should.not.exist(err);
        should.exist(result);
        should.equal(result.length, 1);
        // need to parseFloat the amount value since it is returned as a string
        // because loopback does not have a known "decimal" datatype
        should.deepEqual(parseFloat(result[0].__data.amount), data[0].amount);
        done();
      });
    });

    it('find instance with a numeric datatype', function(done) {
      Expense.find({where: {id: 258}}, function(err, result) {
        should.not.exist(err);
        should.exist(result);
        should.equal(result.length, 1);
        should.deepEqual(parseInt(result[0].__data.id), data[2].id);
        done();
      });
    });
  });

  it('should run migration', function(done) {
    db.automigrate('PostWithBoolean', function() {
      done();
    });
  });

  let post;

  it('should support boolean types with true value', function(done) {
    Post.create(
      {title: 'T1', content: 'C1', approved: true, created: created},
      function(err, p) {
        should.not.exists(err);
        post = p;
        Post.findById(p.id, function(err, p) {
          should.not.exists(err);
          p.should.have.property('approved', true);
          p.created.getTime().should.be.eql(created.getTime());
          done();
        });
      },
    );
  });

  it('should preserve property `count` after query execution', function(done) {
    Post.create(
      {title: 'T10', content: 'C10'},
      function(err, p) {
        if (err) return done(err);
        post = p;
        const query = "UPDATE PostWithBoolean SET title ='T20' WHERE id=" + post.id;
        db.connector.execute(query, function(err, results) {
          results.should.have.property('count', 1);
          results.should.have.property('affectedRows', 1);
          done(err);
        });
      },
    );
  });

  it('should support `rows` if RETURNING used after UPDATE', function(done) {
    Post.create(
      {title: 'rows returned from update', content: 'Content'},
      function(err, p) {
        if (err) return done(err);
        post = p;
        const query = 'UPDATE PostWithBoolean SET title =\'something else\' WHERE id=' + post.id + ' RETURNING id';
        db.connector.execute(query, function(err, results) {
          results.should.have.property('count', 1);
          results.should.have.property('affectedRows', 1);
          results.rows[0].id.should.eql(post.id);
          done(err);
        });
      },
    );
  });

  it('should support updating boolean types with false value', function(done) {
    Post.update({id: post.id}, {approved: false}, function(err) {
      should.not.exists(err);
      Post.findById(post.id, function(err, p) {
        should.not.exists(err);
        p.should.have.property('approved', false);
        done();
      });
    });
  });

  it('should support creating and updating arrays with default dataType', function(done) {
    let postId;
    Post.create({title: 'Updating Arrays', content: 'Content', tags: ['AA', 'AB']})
      .then((post)=> {
        postId = post.id;
        post.should.have.property('tags');
        post.tags.should.be.Array();
        post.tags.length.should.eql(2);
        post.tags.toArray().should.eql(['AA', 'AB']);
        return Post.updateAll({where: {id: postId}}, {tags: ['AA', 'AC']});
      })
      .then(()=> {
        return Post.findOne({where: {id: postId}});
      })
      .then((post)=> {
        post.should.have.property('tags');
        post.tags.should.be.Array();
        post.tags.length.should.eql(2);
        post.tags.toArray().should.eql(['AA', 'AC']);
        done();
      })
      .catch((error) => {
        done(error);
      });
  });

  it('should support creating and updating arrays with "varchar[]" dataType', function(done) {
    let postId;
    Post.create({title: 'Updating Arrays', content: 'Content', categories: ['AA', 'AB']})
      .then((post)=> {
        postId = post.id;
        post.should.have.property('categories');
        post.should.have.property('categories');
        post.categories.should.be.Array();
        post.categories.length.should.eql(2);
        post.categories.toArray().should.eql(['AA', 'AB']);
        return Post.updateAll({where: {id: postId}}, {categories: ['AA', 'AC']});
      })
      .then(()=> {
        return Post.findOne({where: {id: postId}});
      })
      .then((post)=> {
        post.should.have.property('categories');
        post.categories.should.be.Array();
        post.categories.length.should.eql(2);
        post.categories.toArray().should.eql(['AA', 'AC']);
        done();
      })
      .catch((error) => {
        done(error);
      });
  });

  context('array operators', () => {
    before(deleteTestFixtures);
    before(createTestFixtures);
    it('should support contains filter for array type field', async () => {
      const found = await Post.find({where: {and: [
        {
          categories: {'contains': ['LoopBack', 'Community']},
        },
      ]}});
      found.map(p => p.title).should.deepEqual(['Growing LoopBack Community']);
    });
    it('should support containedBy filter for array type field', async () => {
      const found = await Post.find({where: {and: [
        {
          categories: {'containedBy': ['LoopBack', 'Community', 'SomethingElse']},
        },
      ]}});
      found.map(p => p.title).should.deepEqual(['Growing LoopBack Community']);
    });
    it('should support containsAnyOf filter for array type field', async () => {
      const found = await Post.find({where: {and: [
        {
          categories: {'containsAnyOf': ['LoopBack']},
        },
      ]}});
      found.map(p => p.title).should.deepEqual([
        'LoopBack Participates in Hacktoberfest',
        'Growing LoopBack Community',
      ]);
    });
    function deleteTestFixtures(done) {
      Post.destroyAll(function(err) {
        should.not.exist(err);
        done();
      });
    }
    function createTestFixtures(done) {
      Post.createAll([
        {
          title: 'LoopBack Participates in Hacktoberfest',
          categories: ['LoopBack', 'Hacktoberfest'],
        },
        {
          title: 'Growing LoopBack Community',
          categories: ['LoopBack', 'Community'],
        },
      ], done);
    }
  });

  it('should support full text search for text type fields using simple string query', async () => {
    await Post.create({
      title: 'Loopback joined the OpenJS Foundation',
      categories: ['Loopback', 'Announcements'],
    });
    await Post.create({
      title: 'Loopback is a new incubating project in the OpenJS foundation',
      categories: ['Loopback', 'Community'],
    });

    const found = await Post.find({where: {and: [
      {
        title: {match: 'joining'},
      },
    ]}});
    found.map(p => p.title).should.deepEqual(['Loopback joined the OpenJS Foundation']);
  });

  it('should support boolean types with false value', function(done) {
    Post.create(
      {title: 'T2', content: 'C2', approved: false, created: created},
      function(err, p) {
        should.not.exists(err);
        post = p;
        Post.findById(p.id, function(err, p) {
          should.not.exists(err);
          p.should.have.property('approved', false);
          done();
        });
      },
    );
  });

  it('should support date types with eq', function(done) {
    Post.find({
      where: {created: created},
    }, function(err, posts) {
      if (err) return done(err);
      posts.length.should.eql(2);
      done();
    });
  });

  it('should support date types with between', function(done) {
    Post.find({
      where: {
        created: {
          between: [new Date(Date.now() - 5000), new Date(Date.now() + 5000)],
        }},
    }, function(err, posts) {
      if (err) return done(err);
      posts.length.should.eql(2);
      done();
    });
  });

  it('should return the model instance for upsert', function(done) {
    Post.upsert({idCol: post.id, title: 'T2_new', content: 'C2_new',
      approved: true}, function(err, p) {
      p.should.have.property('idCol', post.id);
      p.should.have.property('title', 'T2_new');
      p.should.have.property('content', 'C2_new');
      p.should.have.property('approved', true);
      done();
    });
  });

  it('should return the model instance for upsert when id is not present',
    function(done) {
      Post.upsert({title: 'T2_new', content: 'C2_new', approved: true},
        function(err, p) {
          p.should.have.property('idCol');
          p.should.have.property('title', 'T2_new');
          p.should.have.property('content', 'C2_new');
          p.should.have.property('approved', true);
          done();
        });
    });

  it('should escape number values to defect SQL injection in findById',
    function(done) {
      Post.findById('(SELECT 1+1)', function(err, p) {
        should.exists(err);
        done();
      });
    });

  it('should escape number values to defect SQL injection in find (where)',
    function(done) {
      Post.find({where: {idCol: '(SELECT 1+1)'}}, function(err, p) {
        should.exists(err);
        done();
      });
    });

  it('should escape number values to defect SQL injection in find with gt',
    function(done) {
      Post.find({where: {idCol: {gt: '(SELECT 1+1)'}}}, function(err, p) {
        should.exists(err);
        done();
      });
    });

  it('should escape number values to defect SQL injection in find (limit)',
    function(done) {
      Post.find({limit: '(SELECT 1+1)'}, function(err, p) {
        should.exists(err);
        done();
      });
    });

  it('should escape number values to defect SQL injection in find with inq',
    function(done) {
      Post.find({where: {idCol: {inq: ['(SELECT 1+1)']}}}, function(err, p) {
        should.exists(err);
        done();
      });
    });

  context('GeoPoint types', function() {
    const GeoPoint = juggler.ModelBuilder.schemaTypes.geopoint;
    let loc;

    it('should support GeoPoint types', function(done) {
      loc = new GeoPoint({lng: 10, lat: 20});
      Post.create({title: 'T1', content: 'C1', loc: loc}, function(err, p) {
        should.not.exists(err);
        Post.findById(p.id, function(err, p) {
          should.not.exists(err);
          p.loc.lng.should.be.eql(10);
          p.loc.lat.should.be.eql(20);
          done();
        });
      });
    });

    it('should support simple where filter', function(done) {
      loc = new GeoPoint({lng: 5, lat: -10});
      Post.create({title: 'T2', content: 'C2', loc: loc}, function(err, p) {
        should.not.exists(err);
        Post.find({where: {loc: loc}}, function(err, post) {
          should.not.exist(err);
          should.exist(post);
          post.length.should.equal(1);
          should.exist(post[0].loc);
          post[0].loc.lng.should.equal(loc.lng);
          post[0].loc.lat.should.equal(loc.lat);
          done();
        });
      });
    });

    it('should support complicated where filter', function(done) {
      Post.find({where: {and: [{loc: loc}, {title: {like: '%t%'}}]}}, function(err, post) {
        should.not.exist(err);
        should.exist(post);
        post.length.should.equal(0);
        done();
      });
    });

    it('should disregard empty and/or fields', function(done) {
      Post.find({where: {and: []}}, function(err, post) {
        should.not.exist(err);
        should.exist(post);
        post.length.should.not.equal(0);
        done();
      });
    });

    it('should preserve order of and/or in where', async function() {
      await Post.create({title: 'T3', content: 'C3', approved: false});
      // WHERE (title='T3' OR approved=false) AND (content='C2')
      const posts = await Post.find({where: {or: [{title: 'T3'},
        {approved: false}], content: 'C2'}});
      posts.length.should.equal(0);
    });
  });

  context('pattern matching operators', function() {
    before(deleteTestFixtures);
    before(createTestFixtures);

    it('supports case sensitive queries using like', function(done) {
      Post.find({where: {content: {like: '%TestCase%'}}}, function(err, posts) {
        if (err) return done(err);
        posts.length.should.equal(1);
        posts[0].content.should.equal('T1_TestCase');
        done();
      });
    });

    it('rejects case insensitive queries using like', function(done) {
      Post.find({where: {content: {like: '%tesTcasE%'}}}, function(err, posts) {
        if (err) return done(err);
        posts.length.should.equal(0);
        done();
      });
    });

    it('supports like for no match', function(done) {
      Post.find({where: {content: {like: '%TestXase%'}}}, function(err, posts) {
        if (err) return done(err);
        posts.length.should.equal(0);
        done();
      });
    });

    it('supports negative case sensitive queries using nlike', function(done) {
      Post.find({where: {content: {nlike: '%Case%'}}}, function(err, posts) {
        if (err) return done(err);
        posts.length.should.equal(0);
        done();
      });
    });

    it('rejects negative case insensitive queries using nlike', function(done) {
      Post.find({where: {content: {nlike: '%casE%'}}}, function(err, posts) {
        if (err) return done(err);
        posts.length.should.equal(2);
        done();
      });
    });

    it('supports nlike for no match', function(done) {
      Post.find({where: {content: {nlike: '%TestXase%'}}},
        function(err, posts) {
          if (err) return done(err);
          posts.length.should.equal(2);
          done();
        });
    });

    it('supports case insensitive queries using ilike', function(done) {
      Post.find({where: {content: {ilike: '%tesTcasE%'}}},
        function(err, posts) {
          if (err) return done(err);
          posts.length.should.equal(1);
          posts[0].content.should.equal('T1_TestCase');
          done();
        });
    });

    it('supports ilike for no match', function(done) {
      Post.find({where: {content: {ilike: '%tesTxasE%'}}},
        function(err, posts) {
          if (err) return done(err);
          posts.length.should.equal(0);
          done();
        });
    });

    it('supports negative case insensitive queries using nilike',
      function(done) {
        Post.find({where: {content: {nilike: '%casE%'}}}, function(err, posts) {
          if (err) return done(err);
          posts.length.should.equal(0);
          done();
        });
      });

    it('supports nilike for no match', function(done) {
      Post.find({where: {content: {nilike: '%tesTxasE%'}}},
        function(err, posts) {
          if (err) return done(err);
          posts.length.should.equal(2);
          done();
        });
    });

    it('supports like for date types (with explicit typecast)', function(done) {
      PostWithDate.find({where: {created: {like: '%-05-%'}}}, function(err, result) {
        should.not.exists(err);
        result.length.should.equal(1);
        done();
      });
    });

    it('supports case insensitive queries using ilike for date types (with explicit typecast)', function(done) {
      PostWithDate.find({where: {created: {ilike: '%-05-%'}}}, function(err, result) {
        should.not.exists(err);
        result.length.should.equal(1);
        done();
      });
    });

    it('supports nlike for no match for date types (with explicit typecast)', function(done) {
      PostWithDate.find({where: {content: {nlike: '%07%'}}},
        function(err, posts) {
          should.not.exists(err);
          posts.length.should.equal(2);
          done();
        });
    });

    it('supports case insensitive queries using nilike for date types (with explicit typecast)', function(done) {
      PostWithDate.find({where: {created: {nilike: '%07%'}}}, function(err, result) {
        should.not.exists(err);
        result.length.should.equal(2);
        done();
      });
    });

    function deleteTestFixtures(done) {
      Post.destroyAll(function(err) {
        should.not.exist(err);
        if (PostWithDate) return PostWithDate.destroyAll(done);
        done();
      });
    }

    function createTestFixtures(done) {
      PostWithDate = db.define('PostWithDate', {
        title: {type: String, length: 255, index: true},
        content: {type: String},
        created: {
          type: String,
          postgresql: {
            dataType: 'timestamp with time zone',
          },
        },
      });
      db.automigrate(function(err, result) {
        if (err) throw err;
        Post.createAll([{
          title: 't1',
          content: 'T1_TestCase',
        }, {
          title: 't2',
          content: 'T2_TheOtherCase',
        }], function(err, result) {
          should.not.exist(err);
          PostWithDate.createAll([
            {
              title: 'Title 1',
              content: 'Content 1',
              created: '2017-05-17 12:00:01',
            },
            {
              title: 'Title 2',
              content: 'Content 2',
              created: '2017-04-17 12:00:01',
            },
          ], done);
        });
      });
    }
  });

  context('regexp operator', function() {
    before(function deleteTestFixtures(done) {
      Post.destroyAll(done);
    });
    before(function createTestFixtures(done) {
      Post.createAll([{
        title: 'a',
        content: 'AAA',
      }, {
        title: 'b',
        content: 'BBB',
      }], done);
    });
    after(function deleteTestFixtures(done) {
      Post.destroyAll(done);
    });

    context('with regex strings', function() {
      context('using no flags', function() {
        it('should work', function(done) {
          Post.find({where: {content: {regexp: '^A'}}}, function(err, posts) {
            should.not.exist(err);
            posts.length.should.equal(1);
            posts[0].content.should.equal('AAA');
            done();
          });
        });
      });

      context('using flags', function() {
        beforeEach(function addSpy() {
          sinon.stub(console, 'warn');
        });
        afterEach(function removeSpy() {
          console.warn.restore();
        });

        it('should work', function(done) {
          Post.find({where: {content: {regexp: '^a/i'}}}, function(err, posts) {
            should.not.exist(err);
            posts.length.should.equal(1);
            posts[0].content.should.equal('AAA');
            done();
          });
        });

        it('should print a warning when the global flag is set',
          function(done) {
            Post.find({where: {content: {regexp: '^a/g'}}}, function(err, posts) {
              console.warn.calledOnce.should.be.ok;
              done();
            });
          });

        it('should print a warning when the multiline flag is set',
          function(done) {
            Post.find({where: {content: {regexp: '^a/m'}}}, function(err, posts) {
              console.warn.calledOnce.should.be.ok;
              done();
            });
          });
      });
    });

    context('with regex literals', function() {
      context('using no flags', function() {
        it('should work', function(done) {
          Post.find({where: {content: {regexp: /^A/}}}, function(err, posts) {
            should.not.exist(err);
            posts.length.should.equal(1);
            posts[0].content.should.equal('AAA');
            done();
          });
        });
      });

      context('using flags', function() {
        beforeEach(function addSpy() {
          sinon.stub(console, 'warn');
        });
        afterEach(function removeSpy() {
          console.warn.restore();
        });

        it('should work', function(done) {
          Post.find({where: {content: {regexp: /^a/i}}}, function(err, posts) {
            should.not.exist(err);
            posts.length.should.equal(1);
            posts[0].content.should.equal('AAA');
            done();
          });
        });

        it('should print a warning when the global flag is set',
          function(done) {
            Post.find({where: {content: {regexp: /^a/g}}}, function(err, posts) {
              console.warn.calledOnce.should.be.ok;
              done();
            });
          });

        it('should print a warning when the multiline flag is set',
          function(done) {
            Post.find({where: {content: {regexp: /^a/m}}}, function(err, posts) {
              console.warn.calledOnce.should.be.ok;
              done();
            });
          });
      });
    });

    context('with regex objects', function() {
      beforeEach(function addSpy() {
        sinon.stub(console, 'warn');
      });
      afterEach(function removeSpy() {
        console.warn.restore();
      });

      context('using no flags', function() {
        it('should work', function(done) {
          Post.find({where: {content: {regexp: new RegExp(/^A/)}}},
            function(err, posts) {
              should.not.exist(err);
              posts.length.should.equal(1);
              posts[0].content.should.equal('AAA');
              done();
            });
        });
      });

      context('using flags', function() {
        it('should work', function(done) {
          Post.find({where: {content: {regexp: new RegExp(/^a/i)}}},
            function(err, posts) {
              should.not.exist(err);
              posts.length.should.equal(1);
              posts[0].content.should.equal('AAA');
              done();
            });
        });

        it('should print a warning when the global flag is set',
          function(done) {
            Post.find({where: {content: {regexp: new RegExp(/^a/g)}}},
              function(err, posts) {
                console.warn.calledOnce.should.be.ok;
                done();
              });
          });

        it('should print a warning when the multiline flag is set',
          function(done) {
            Post.find({where: {content: {regexp: new RegExp(/^a/m)}}},
              function(err, posts) {
                console.warn.calledOnce.should.be.ok;
                done();
              });
          });
      });
    });
  });

  context('json data type', function() {
    let Customer;

    before(function(done) {
      db = global.getDataSource();

      Customer = db.define('Customer', {
        address: {
          type: 'object',
          postgresql: {
            dataType: 'json',
          },
        },
      });

      db.automigrate(function(err) {
        if (err) return done(err);
        Customer.createAll([{
          address: {
            city: 'Springfield',
            street: {
              number: 42,
            },
          },
        }, {
          address: {
            city: 'Hill Valley',
            street: {
              number: 56,
            },
          },
        }], function(err, customers) {
          return done(err);
        });
      });
    });

    it('allows querying for nested json properties', function(done) {
      Customer.find({
        where: {
          'address.city': 'Hill Valley',
        },
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(1);
        results[0].address.city.should.eql('Hill Valley');
        done();
      });
    });

    it('preserves scalar IN SQL for nested JSON properties', function() {
      db.connector
        .buildWhere('Customer', {'address.city': {inq: ['Hill Valley', 'Springfield']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "address"->>\'city\' IN (?,?)',
          params: ['Hill Valley', 'Springfield'],
        });

      db.connector
        .buildWhere('Customer', {'address.street.number': {inq: [42, 56]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "address"->\'street\'->>\'number\' IN (?,?)',
          params: [42, 56],
        });

      db.connector
        .buildWhere('Customer', {'address.city': {nin: ['Hill Valley']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "address"->>\'city\' NOT IN (?)',
          params: ['Hill Valley'],
        });
    });

    it('queries multiple levels of nesting', function(done) {
      Customer.find({
        where: {
          'address.street.number': 56,
        },
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(1);
        results[0].address.city.should.eql('Hill Valley');
        done();
      });
    });

    it('queries nested JSON values with inq', function(done) {
      Customer.find({
        where: {'address.city': {inq: ['Hill Valley', 'Springfield']}},
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(2);
        done();
      });
    });

    it('queries nested JSON values with nin', function(done) {
      Customer.find({
        where: {'address.city': {nin: ['Hill Valley']}},
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(1);
        results[0].address.city.should.eql('Springfield');
        done();
      });
    });

    it('allows ordering by nested json properties', function(done) {
      Customer.find({
        order: ['address.city DESC'],
      }, function(err, results1) {
        if (err) return done(err);
        results1[0].address.city.should.eql('Springfield');
        Customer.find({
          order: ['address.city ASC'],
        }, function(err, results2) {
          if (err) return done(err);
          results2[0].address.city.should.eql('Hill Valley');
          done();
        });
      });
    });

    it('allows querying for null values', function(done) {
      Customer.find({
        where: {
          'address.city': null,
        },
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(0);
        done();
      });
    });

    it('allows querying for null values in nested properties', function(done) {
      Customer.find({
        where: {
          'address.street.number': null,
        },
      }, function(err, results) {
        if (err) return done(err);
        results.length.should.eql(0);
        done();
      });
    });

    it('should return array of models with saved json object for createAll()', function(done) {
      Customer.createAll([{
        address: {
          city: 'New Delhi',
          street: {
            number: 42,
          },
        },
      }, {
        address: {
          city: 'Hilton',
          street: {
            number: 56,
          },
        },
      }], function(err, customers) {
        should.not.exists(err);
        should.equal(customers.length, 2);
        should.equal(customers[0].address.city, 'New Delhi');
        should.equal(customers[0].address.street.number, 42);
        should.equal(customers[1].address.city, 'Hilton');
        should.equal(customers[1].address.street.number, 56);
        done();
      });
    });
  });

  it('should return array of models with id column value for createAll()', function(done) {
    Post.createAll([
      {title: 'Title-1', content: 'Content-1', approved: true, created: created},
      {title: 'Title-2', content: 'Content-2', approved: true, created: created},
      {title: 'Title-3', content: 'Content-3', approved: true, created: created},
      {title: 'Title-4', content: 'Content-4', approved: true, created: created},
    ],
    function(err, result) {
      should.not.exists(err);
      should.equal(result.length, 4);
      for (let i = 0; i < result.length; i++) {
        result[i].should.have.property('idCol');
        result[i].should.have.property('title');
        result[i].should.have.property('loc');
      }
      done();
    });
  });

  context('handle inq and nin operators', function() {
    let ItemWithJsonb, ItemWithArray, ParentDoc, ChildRef;

    before(function(done) {
      db = global.getDataSource();

      ItemWithJsonb = db.define('ItemWithJsonb', {
        name: {type: String},
        tags: {type: [String], postgresql: {dataType: 'JSONB'}},
        jsonTags: {type: [String], postgresql: {dataType: 'JSON'}},
        legacyTags: {type: [String], postgresql: {dataType: 'TEXT'}},
        numericTags: {type: [Number], postgresql: {dataType: 'JSONB'}},
        booleanTags: {type: [Boolean], postgresql: {dataType: 'JSONB'}},
        objectTags: {type: [Object], postgresql: {dataType: 'JSONB'}},
        meta: {type: Object, postgresql: {dataType: 'JSONB'}},
      });

      ItemWithArray = db.define('ItemWithArray', {
        name: {type: String},
        nums: {type: [Number], postgresql: {dataType: 'INTEGER[]'}},
        codes: {type: [String], postgresql: {dataType: 'TEXT[]'}},
        flags: {type: [Boolean], postgresql: {dataType: 'BOOLEAN[]'}},
        discoverednums: {type: [Number], postgresql: {dataType: 'INTEGER[]'}},
        inferredNums: {type: [Number]},
        bigNums: {type: [Number], postgresql: {dataType: 'BIGINT[]'}},
        decimalNums: {type: [Number], postgresql: {dataType: 'NUMERIC[]'}},
        uuids: {type: [String], postgresql: {dataType: 'UUID[]'}},
        varcharCodes: {type: [String], postgresql: {dataType: 'VARCHAR[]'}},
        concreteNums: {type: [Number], postgresql: {dataType: 'NUMERIC'}},
      });

      ParentDoc = db.define('ParentDoc', {
        id: {type: Number, id: true},
        childIds: {type: [String], postgresql: {dataType: 'varchar[]'}},
      });

      ChildRef = db.define('ChildRef', {
        id: {type: String, id: true},
        label: {type: String},
      });

      ParentDoc.referencesMany(ChildRef, {
        as: 'children',
        foreignKey: 'childIds',
      });
      // referencesMany normalizes the FK property; restore its actual SQL type.
      ParentDoc.definition.properties.childIds.postgresql = {dataType: 'varchar[]'};

      db.automigrate(
        ['ItemWithJsonb', 'ItemWithArray', 'ParentDoc', 'ChildRef'],
        function(err) {
          if (err) return done(err);

          const schema = db.connector.schema('ItemWithJsonb');
          const tables = [
            db.connector.table('ItemWithJsonb'),
            db.connector.table('ItemWithArray'),
            db.connector.table('ParentDoc'),
          ];
          db.connector.execute(
            'SELECT table_name, column_name, udt_name ' +
              'FROM information_schema.columns ' +
              'WHERE table_schema = $1 AND table_name = ANY($2::text[])',
            [schema, tables],
            function(schemaErr, columns) {
              if (schemaErr) return done(schemaErr);
              const actualTypes = {};
              columns.forEach((column) => {
                actualTypes[`${column.table_name}.${column.column_name}`] =
                  column.udt_name;
              });
              actualTypes['itemwithjsonb.numerictags'].should.equal('jsonb');
              actualTypes['itemwitharray.nums'].should.equal('_int4');
              actualTypes['itemwitharray.bignums'].should.equal('_int8');
              actualTypes['itemwitharray.decimalnums'].should.equal('_numeric');
              actualTypes['itemwitharray.uuids'].should.equal('_uuid');
              actualTypes['itemwitharray.varcharcodes'].should.equal('_varchar');
              actualTypes['parentdoc.childids'].should.equal('_varchar');
              done();
            },
          );
        },
      );
    });

    function cleanup(done) {
      async.parallel(
        [
          cb => ItemWithJsonb.destroyAll(cb),
          cb => ItemWithArray.destroyAll(cb),
          cb => ParentDoc.destroyAll(cb),
          cb => ChildRef.destroyAll(cb),
        ],
        done,
      );
    }

    beforeEach(cleanup);
    after(cleanup);

    it('preserves scalar inq and builds type-aware SQL for collection properties', function() {
      db.connector
        .buildWhere('ItemWithJsonb', {name: {inq: ['j1', 'j2']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "name" IN (?,?)',
          params: ['j1', 'j2'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {tags: {inq: ['bar', 'foo']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN ' +
            'jsonb_typeof("tags") = \'array\' THEN "tags" ELSE \'[]\'::jsonb END) ' +
            'AS _lb_array(value) WHERE _lb_array.value IN (CAST(? AS JSONB),CAST(? AS JSONB)))',
          params: ['"bar"', '"foo"'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {jsonTags: {inq: ['bar', 'foo']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN ' +
            'jsonb_typeof("jsontags"::jsonb) = \'array\' THEN "jsontags"::jsonb ' +
            'ELSE \'[]\'::jsonb END) AS _lb_array(value) WHERE ' +
            '_lb_array.value IN (CAST(? AS JSONB),CAST(? AS JSONB)))',
          params: ['"bar"', '"foo"'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {numericTags: {inq: [1, 2]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN ' +
            'jsonb_typeof("numerictags") = \'array\' THEN "numerictags" ' +
            'ELSE \'[]\'::jsonb END) AS _lb_array(value) WHERE ' +
            '_lb_array.value IN (CAST(? AS JSONB),CAST(? AS JSONB)))',
          params: ['1', '2'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {booleanTags: {inq: [true]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN ' +
            'jsonb_typeof("booleantags") = \'array\' THEN "booleantags" ' +
            'ELSE \'[]\'::jsonb END) AS _lb_array(value) WHERE ' +
            '_lb_array.value IN (CAST(? AS JSONB)))',
          params: ['true'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {objectTags: {inq: [{code: 'x'}]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN ' +
            'jsonb_typeof("objecttags") = \'array\' THEN "objecttags" ' +
            'ELSE \'[]\'::jsonb END) AS _lb_array(value) WHERE ' +
            '_lb_array.value IN (CAST(? AS JSONB)))',
          params: ['{"code":"x"}'],
        });

      // JSON objects are matched as whole values, not treated like JSON arrays.
      db.connector
        .buildWhere('ItemWithJsonb', {
          meta: {inq: [{env: 'prod'}, {env: 'dev'}]},
        })
        .toJSON()
        .should.eql({
          sql: 'WHERE "meta"::jsonb IN (CAST(? AS JSONB),CAST(? AS JSONB))',
          params: ['{"env":"prod"}', '{"env":"dev"}'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {
          meta: {nin: [{env: 'prod'}]},
        })
        .toJSON()
        .should.eql({
          sql: 'WHERE "meta"::jsonb NOT IN (CAST(? AS JSONB))',
          params: ['{"env":"prod"}'],
        });

      db.connector
        .buildWhere('ItemWithArray', {nums: {inq: [1, 2]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "nums" && array[?,?]::INTEGER[]',
          params: [1, 2],
        });

      db.connector
        .buildWhere('ItemWithArray', {codes: {inq: ['100', '200']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "codes" && array[?,?]::TEXT[]',
          params: ['100', '200'],
        });

      db.connector
        .buildWhere('ItemWithArray', {codes: {inq: ['["100","abc"]']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "codes" && array[?]::TEXT[]',
          params: ['["100","abc"]'],
        });

      db.connector
        .buildWhere('ItemWithArray', {flags: {inq: [true]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "flags" && array[?]::BOOLEAN[]',
          params: [true],
        });

      // A generic ARRAY declaration does not identify the element type.
      const propPg = ItemWithArray.definition.properties.discoverednums.postgresql;
      const prevDataType = propPg.dataType;
      propPg.dataType = 'ARRAY';
      try {
        let resolutionError;
        try {
          db.connector.buildWhere('ItemWithArray', {discoverednums: {inq: [10]}});
        } catch (err) {
          resolutionError = err;
        }
        should.exist(resolutionError);
        resolutionError.message.should.containEql('concrete PostgreSQL array type');
      } finally {
        propPg.dataType = prevDataType;
      }

      db.connector
        .buildExpression(
          '"inferrednums"',
          'containsAnyOf',
          [10],
          ItemWithArray.definition.properties.inferredNums,
        )
        .toJSON()
        .should.eql({
          sql: '"inferrednums" && array[?]::INTEGER[]',
          params: [10],
        });

      propPg.dataType = 'VARCHAR []';
      try {
        db.connector
          .buildWhere('ItemWithArray', {discoverednums: {inq: ['a']}})
          .sql.should.containEql('::VARCHAR[]');
      } finally {
        propPg.dataType = prevDataType;
      }

      db.connector
        .buildWhere('ItemWithArray', {concreteNums: {inq: [1.5]}})
        .sql.should.containEql('::NUMERIC[]');

      db.connector
        .buildWhere('ItemWithArray', {bigNums: {inq: [1, 2]}})
        .sql.should.containEql('::BIGINT[]');
      db.connector
        .buildWhere('ItemWithArray', {decimalNums: {inq: [1.5]}})
        .sql.should.containEql('::NUMERIC[]');
      db.connector
        .buildWhere('ItemWithArray', {uuids: {inq: ['00000000-0000-0000-0000-000000000001']}})
        .sql.should.containEql('::UUID[]');
      db.connector
        .buildWhere('ItemWithArray', {varcharCodes: {inq: ['x']}})
        .sql.should.containEql('::VARCHAR[]');

      db.connector
        .buildWhere('ItemWithArray', {nums: {nin: [1, 2]}})
        .toJSON()
        .should.eql({
          sql: 'WHERE NOT COALESCE(("nums" && array[?,?]::INTEGER[]), FALSE)',
          params: [1, 2],
        });
      db.connector.buildWhere('ItemWithArray', {nums: {nin: []}})
        .sql.should.equal('');
      db.connector.buildWhere('ItemWithArray', {nums: {inq: [null]}})
        .sql.should.equal('WHERE 1 = 0');
      db.connector.buildWhere('ItemWithArray', {nums: {nin: [null]}})
        .sql.should.equal('WHERE 1 = 1');
      db.connector.buildWhere('ItemWithJsonb', {tags: {inq: []}})
        .sql.should.equal('WHERE 1 = 0');
      db.connector.buildWhere('ItemWithJsonb', {tags: {nin: []}})
        .sql.should.equal('');
      db.connector.buildWhere('ItemWithJsonb', {tags: {inq: [null]}})
        .sql.should.equal('WHERE 1 = 0');
      db.connector.buildWhere('ItemWithJsonb', {tags: {nin: [null]}})
        .sql.should.equal('WHERE 1 = 1');

      db.connector
        .buildWhere('ItemWithJsonb', {
          legacyTags: {inq: ['["foo"]', '["bar"]']},
        })
        .toJSON()
        .should.eql({
          sql: 'WHERE "legacytags" IN (?,?)',
          params: ['["foo"]', '["bar"]'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {
          legacyTags: {nin: ['["foo"]']},
        })
        .toJSON()
        .should.eql({
          sql: 'WHERE "legacytags" NOT IN (?)',
          params: ['["foo"]'],
        });

      db.connector
        .buildWhere('ItemWithJsonb', {objectTags: {nin: [{code: 'x'}]}})
        .sql.should.containEql('WHERE NOT (EXISTS');
      db.connector
        .buildWhere('ItemWithJsonb', {name: {nin: ['j1', 'j2']}})
        .toJSON()
        .should.eql({
          sql: 'WHERE "name" NOT IN (?,?)',
          params: ['j1', 'j2'],
        });

      db.connector
        .buildWhere('ItemWithArray', {codes: {inq: []}})
        .toJSON()
        .should.eql({
          sql: 'WHERE 1 = 0',
          params: [],
        });

      db.connector
        .buildExpression(
          '"codes"',
          'containsAnyOf',
          [],
          ItemWithArray.definition.properties.codes,
        )
        .toJSON()
        .should.eql({
          sql: '1 = 0',
          params: [],
        });

      const insert = db.connector.buildInsert('ItemWithArray', {
        nums: [1, 3],
        codes: ['100', 'abc'],
        flags: [true],
      }, {});
      insert.params.should.eql([[1, 3], ['100', 'abc'], [true]]);
      db.connector.columnDataType('ItemWithArray', 'nums').should.equal('INTEGER[]');
      db.connector.columnDataType('ItemWithArray', 'codes').should.equal('TEXT[]');
      db.connector.columnDataType('ItemWithArray', 'flags').should.equal('BOOLEAN[]');
      db.connector.toColumnValue(
        ItemWithArray.definition.properties.nums,
        '[1,3]',
      ).should.eql([1, 3]);
      db.connector.toColumnValue(
        ItemWithArray.definition.properties.nums,
        '[1,3]',
        true,
      ).should.equal('[1,3]');
      db.connector.toColumnValue(
        ItemWithArray.definition.properties.codes,
        '["100","abc"]',
      ).should.eql(['100', 'abc']);
      db.connector.buildInsert('ItemWithArray', {nums: '[1,3]'}, {})
        .params.should.eql([[1, 3]]);

      const jsonInsert = db.connector.buildInsert('ItemWithJsonb', {
        tags: ['foo'],
        jsonTags: ['bar'],
        numericTags: [1, 3],
      }, {});
      jsonInsert.params.should.eql(['["foo"]', '["bar"]', '[1,3]']);
    });

    it('finds any matching element in JSON, JSONB, and native array columns', function(done) {
      async.series(
        [
          cb => ItemWithJsonb.create({
            name: 'j1', tags: ['foo'], jsonTags: ['foo'], legacyTags: ['foo'],
            numericTags: [1, 3],
            booleanTags: [true], objectTags: [{code: 'x'}], meta: {env: 'prod'},
          }, cb),
          cb => ItemWithJsonb.create({
            name: 'j2', tags: ['bar'], jsonTags: ['bar'], legacyTags: ['bar'],
            numericTags: [2],
            booleanTags: [false], objectTags: [{code: 'y'}], meta: {env: 'dev'},
          }, cb),
          cb => ItemWithJsonb.create({
            name: 'j3', tags: ['other'], jsonTags: ['other'], legacyTags: ['other'],
            numericTags: [4],
            booleanTags: [false], objectTags: [{code: 'z'}], meta: {env: 'stage'},
          }, cb),
          cb => ItemWithJsonb.create({
            name: 'j4', tags: ['foo'], jsonTags: ['foo'], legacyTags: ['foo'],
            numericTags: [5], booleanTags: [true],
            objectTags: [{code: 'x', name: 'Product A'}], meta: {env: 'prod'},
          }, cb),
          cb => ItemWithArray.create({
            name: 'a1',
            nums: [1, 3],
            codes: ['100', 'abc', '["100","abc"]'],
            flags: [true],
          }, cb),
          cb => ItemWithArray.create({
            name: 'a2',
            nums: [2],
            codes: ['200'],
            flags: [false],
          }, cb),
          cb => ItemWithArray.create({
            name: 'a3', nums: null, codes: null, flags: null,
          }, cb),
        ],
        function(err) {
          if (err) return done(err);

          async.parallel(
            [
              cb => ItemWithJsonb.find({
                where: {name: {inq: ['j1', 'j2']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {tags: {inq: ['bar', 'foo']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {tags: {nin: ['foo']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {jsonTags: {inq: ['bar', 'foo']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {
                  legacyTags: {inq: ['["foo"]', '["bar"]']},
                },
                order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {
                  legacyTags: {nin: ['["foo"]']},
                },
                order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {numericTags: {inq: [1, 2]}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {booleanTags: {inq: [true]}}, order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {objectTags: {inq: [{code: 'x'}, {code: 'z'}]}},
                order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {objectTags: {inq: [{code: 'x', name: 'Product A'}]}},
                order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {meta: {inq: [{env: 'prod'}, {env: 'dev'}]}},
                order: 'id ASC',
              }, cb),
              cb => ItemWithJsonb.find({
                where: {meta: {nin: [{env: 'prod'}]}},
                order: 'id ASC',
              }, cb),
              cb => ItemWithArray.find({
                where: {nums: {inq: [1, 2]}}, order: 'id ASC',
              }, cb),
              cb => ItemWithArray.find({
                where: {nums: {nin: [1]}}, order: 'id ASC',
              }, cb),
              // Keep numeric-looking strings as strings instead of coercing to numbers.
              cb => ItemWithArray.find({
                where: {codes: {inq: ['100', '200']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithArray.find({
                where: {codes: {inq: ['["100","abc"]']}}, order: 'id ASC',
              }, cb),
              cb => ItemWithArray.find({
                where: {flags: {inq: [true]}}, order: 'id ASC',
              }, cb),
              cb => ItemWithArray.find({where: {codes: {inq: []}}}, cb),
            ],
            function(findErr, results) {
              if (findErr) return done(findErr);
              const [byName, byTags, withoutFooTags, byJsonTags, byLegacyTags,
                withoutLegacyFoo, byNumericTags, byBooleanTags, byObjectTags, exactObjectTags,
                byMeta, withoutMetaProd, byNums, withoutOne, byCodes, byJsonLookingCode, byFlags,
                emptyRes] = results;

              byName.map(r => r.name).should.eql(['j1', 'j2']);
              byTags.map(r => r.name).should.eql(['j1', 'j2', 'j4']);
              withoutFooTags.map(r => r.name).should.eql(['j2', 'j3']);
              byJsonTags.map(r => r.name).should.eql(['j1', 'j2', 'j4']);
              byLegacyTags.map(r => r.name).should.eql(['j1', 'j2', 'j4']);
              withoutLegacyFoo.map(r => r.name).should.eql(['j2', 'j3']);
              byNumericTags.map(r => r.name).should.eql(['j1', 'j2']);
              byBooleanTags.map(r => r.name).should.eql(['j1', 'j4']);
              byObjectTags.map(r => r.name).should.eql(['j1', 'j3']);
              exactObjectTags.map(r => r.name).should.eql(['j4']);
              byMeta.map(r => r.name).should.eql(['j1', 'j2', 'j4']);
              withoutMetaProd.map(r => r.name).should.eql(['j2', 'j3']);
              byNums.map(r => r.name).should.eql(['a1', 'a2']);
              withoutOne.map(r => r.name).should.eql(['a2', 'a3']);
              byCodes.map(r => r.name).should.eql(['a1', 'a2']);
              byJsonLookingCode.map(r => r.name).should.eql(['a1']);
              byFlags.map(r => r.name).should.eql(['a1']);
              emptyRes.should.eql([]);
              done();
            },
          );
        },
      );
    });

    it('keeps non-JSON TEXT array properties on legacy IN behavior', function(done) {
      ItemWithJsonb.create({name: 'plainText', legacyTags: []}, function(err) {
        if (err) return done(err);
        const table = db.connector.tableEscaped('ItemWithJsonb');
        const legacyColumn = db.connector.columnEscaped('ItemWithJsonb', 'legacyTags');
        const nameColumn = db.connector.columnEscaped('ItemWithJsonb', 'name');
        db.connector.execute(
          `UPDATE ${table} SET ${legacyColumn} = $1 WHERE ${nameColumn} = $2`,
          ['not-json legacy text', 'plainText'],
          function(updateErr) {
            if (updateErr) return done(updateErr);
            ItemWithJsonb.find({
              where: {
                name: 'plainText',
                legacyTags: {inq: ['not-json legacy text']},
              },
              fields: {name: true},
            }, function(findErr, results) {
              if (findErr) return done(findErr);
              results.map(item => item.name).should.eql(['plainText']);
              done();
            });
          },
        );
      });
    });

    it('works with referencesMany using array keys', function(done) {
      async.series(
        [
          cb => ChildRef.create({id: '10', label: 'first'}, cb),
          cb => ChildRef.create({id: '20', label: 'second'}, cb),
          cb => ChildRef.create({id: '30', label: 'third'}, cb),
          cb => ParentDoc.create({id: 1, childIds: ['10', '30']}, cb),
          cb => ParentDoc.create({id: 2, childIds: []}, cb),
          cb => ParentDoc.create({id: 3, childIds: ['20']}, cb),
          cb => ParentDoc.create({id: 4, childIds: ['10', '20']}, cb),
        ],
        function(err) {
          if (err) return done(err);

          ParentDoc.find({
            where: {childIds: {inq: ['10', '30']}}, order: 'id ASC',
          }, function(findErr, matchingParents) {
            if (findErr) return done(findErr);
            matchingParents.map(parent => parent.id).should.eql([1, 4]);

            ParentDoc.findById(1, function(pErr, parent) {
              if (pErr) return done(pErr);
              parent.children({order: 'id ASC'}, function(cErr, rows) {
                if (cErr) return done(cErr);
                rows.map(r => r.label).should.eql(['first', 'third']);

                ParentDoc.findById(2, function(p2Err, emptyParent) {
                  if (p2Err) return done(p2Err);
                  emptyParent.children(function(c2Err, emptyRows) {
                    if (c2Err) return done(c2Err);
                    emptyRows.should.eql([]);
                    done();
                  });
                });
              });
            });
          });
        },
      );
    });
  });
});

describe('Serial properties', function() {
  let db;

  before(function() {
    db = global.getSchema();
  });

  it('should allow serial properties', function(done) {
    const schema =
      {
        'name': 'TestInventory',
        'options': {
          'idInjection': false,
          'postgresql': {
            'schema': 'public', 'table': 'inventorytest',
          },
        },
        'properties': {
          'productId': {
            'type': 'String', 'required': true, 'id': true,
          },
          'productCode': {
            'type': 'number', 'generated': true,
          },
        },
      };
    const models = db.modelBuilder.buildModels(schema);
    const Model = models['TestInventory'];
    const count = 0;
    Model.attachTo(db);

    db.automigrate(function(err, data) {
      async.series([
        function(callback) {
          Model.destroyAll(callback);
        },
        function(callback) {
          Model.create({productId: 'p001'}, callback);
        },
        function(callback) {
          Model.create({productId: 'p002'}, callback);
        },
        function(callback) {
          Model.findOne({where: {productId: 'p001'}}, function(err, r) {
            r.should.have.property('productId');
            r.should.have.property('productCode', 1);
            callback(null, r);
          });
        },
        function(callback) {
          Model.findOne({where: {productId: 'p002'}}, function(err, r) {
            r.should.have.property('productId');
            r.should.have.property('productCode', 2);
            callback(null, r);
          });
        },
      ], done);
    });
  });
});

const data = [
  {
    id: 1,
    description: 'Expense 1',
    amount: 159.99,
  },
  {
    id: 200,
    description: 'Expense 2',
    amount: 10,
  },
  {
    id: 258,
    description: 'Expense 3',
    amount: 12.49,
  },
];

// FIXME: The following test cases are to be reactivated for PostgreSQL
/*

 test.it('should not generate malformed SQL for number columns set to empty string', function (test) {
 var Post = dataSource.define('posts', {
 title: { type: String }
 , userId: { type: Number }
 });
 var post = new Post({title:'no userId', userId:''});

 Post.destroyAll(function () {
 post.save(function (err, post) {
 var id = post.id
 Post.all({where:{title:'no userId'}}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 });

 test.it('all should support regex', function (test) {
 Post = dataSource.models.Post;

 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id
 Post.all({where:{title:/^PostgreSQL/}}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 });

 test.it('all should support arbitrary expressions', function (test) {
 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id
 Post.all({where:{title:{ilike:'postgres%'}}}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 })

 test.it('all should support like operator ', function (test) {
 Post = dataSource.models.Post;
 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id
 Post.all({where:{title:{like:'%Test%'}}}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 });

 test.it('all should support \'not like\' operator ', function (test) {
 Post = dataSource.models.Post;
 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id
 Post.all({where:{title:{nlike:'%Test%'}}}, function (err, post) {
 test.ok(!err);
 test.ok(post.length===0);
 test.done();
 });
 });
 });
 });

 test.it('all should support arbitrary where clauses', function (test) {
 Post = dataSource.models.Post;
 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id;
 Post.all({where:"title = 'PostgreSQL Test Title'"}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 });

 test.it('all should support arbitrary parameterized where clauses', function (test) {
 Post = dataSource.models.Post;
 Post.destroyAll(function () {
 Post.create({title:'PostgreSQL Test Title'}, function (err, post) {
 var id = post.id;
 Post.all({where:['title = ?', 'PostgreSQL Test Title']}, function (err, post) {
 test.ok(!err);
 test.ok(post[0].id == id);
 test.done();
 });
 });
 });
 });
 */
